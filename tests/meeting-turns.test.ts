import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  EnergyVoiceActivityDetector,
  MeetingAudioPipeline,
  type MeetingAudioFrame,
  type MeetingAudioTransport,
} from "@1122/meeting-audio";
import { MeetingTurnManager } from "@1122/meeting-turns";
import type {
  VoiceTurnHandle,
  VoiceTurnResult,
} from "@1122/voice-conversation";
import { afterEach, describe, expect, it, vi } from "vitest";

function managerFixture(
  options: {
    silenceThresholdMs?: number;
    interruptionSpeechMs?: number;
    maxQueuedResponses?: number;
  } = {},
) {
  const meetingId = randomUUID();
  const workerId = randomUUID();
  const events: AnyDomainEvent[] = [];
  const bus = new InMemoryEventBus();
  bus.subscribeAll((event) => {
    events.push(event);
  });
  const manager = new MeetingTurnManager(bus, {
    meetingId,
    workerId,
    clock: () => Date.now(),
    ...options,
  });
  return { manager, events, meetingId, workerId };
}

function response(participantId = "participant-1") {
  return { responseId: randomUUID(), participantId };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("meeting turn manager", () => {
  it("moves through listening, thinking, requesting-turn, speaking, and listening", async () => {
    const { manager, events } = managerFixture({ silenceThresholdMs: 0 });
    const candidate = response();
    await manager.beginThinking(candidate);
    const permit = await manager.requestTurn(
      candidate,
      new AbortController().signal,
    );
    expect(manager.state).toBe("requesting-turn");
    await manager.beginSpeaking(permit);
    expect(manager.state).toBe("speaking");
    await manager.finishSpeaking(permit, "completed");
    expect(manager.state).toBe("listening");
    expect(
      events
        .filter(({ type }) => type === "meeting.turn.state")
        .map((event) => event.data),
    ).toEqual([
      expect.objectContaining({ from: "listening", to: "thinking" }),
      expect.objectContaining({ from: "thinking", to: "requesting-turn" }),
      expect.objectContaining({ from: "requesting-turn", to: "speaking" }),
      expect.objectContaining({ from: "speaking", to: "listening" }),
    ]);
  });

  it("waits for the configured remote-silence threshold", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { manager } = managerFixture({ silenceThresholdMs: 500 });
    manager.observeRemoteActivity({
      participantId: "participant-1",
      speech: true,
      durationMs: 20,
    });
    const candidate = response();
    await manager.beginThinking(candidate);
    let granted = false;
    const permitPromise = manager
      .requestTurn(candidate, new AbortController().signal)
      .then((permit) => {
        granted = true;
        return permit;
      });
    await vi.advanceTimersByTimeAsync(499);
    expect(granted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(permitPromise).resolves.toMatchObject(candidate);
  });

  it("requires sustained speech before requesting an interruption", async () => {
    const { manager, events } = managerFixture({
      silenceThresholdMs: 0,
      interruptionSpeechMs: 40,
    });
    const candidate = response("participant-a");
    await manager.beginThinking(candidate);
    const permit = await manager.requestTurn(
      candidate,
      new AbortController().signal,
    );
    await manager.beginSpeaking(permit);
    expect(
      manager.observeRemoteActivity({
        participantId: "participant-b",
        speech: true,
        durationMs: 20,
      }),
    ).toEqual({ interrupt: false });
    manager.observeRemoteActivity({
      participantId: "participant-b",
      speech: false,
      durationMs: 20,
    });
    expect(
      manager.observeRemoteActivity({
        participantId: "participant-b",
        speech: true,
        durationMs: 20,
      }),
    ).toEqual({ interrupt: false });
    expect(
      manager.observeRemoteActivity({
        participantId: "participant-b",
        speech: true,
        durationMs: 20,
      }),
    ).toEqual({ interrupt: true });
    expect(
      manager.observeRemoteActivity({
        participantId: "participant-b",
        speech: true,
        durationMs: 20,
      }),
    ).toEqual({ interrupt: false });
    await Promise.resolve();
    expect(
      events.filter(
        ({ type }) => type === "meeting.turn.interruption.requested",
      ),
    ).toHaveLength(1);
    await manager.finishSpeaking(permit, "interrupted");
    expect(manager.state).toBe("listening");
  });

  it("grants queued responses in FIFO order and enforces queue limits", async () => {
    const { manager } = managerFixture({
      silenceThresholdMs: 0,
      maxQueuedResponses: 1,
    });
    const first = response("participant-1");
    const second = response("participant-2");
    const third = response("participant-3");
    await manager.beginThinking(first);
    const firstPermitPromise = manager.requestTurn(
      first,
      new AbortController().signal,
    );
    const secondPermitPromise = manager.requestTurn(
      second,
      new AbortController().signal,
    );
    expect(() =>
      manager.requestTurn(third, new AbortController().signal),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_TURN_QUEUE_FULL" }),
    );
    const firstPermit = await firstPermitPromise;
    await manager.beginSpeaking(firstPermit);
    let secondGranted = false;
    void secondPermitPromise.then(() => {
      secondGranted = true;
    });
    expect(secondGranted).toBe(false);
    await manager.finishSpeaking(firstPermit, "completed");
    const secondPermit = await secondPermitPromise;
    expect(secondPermit.responseId).toBe(second.responseId);
  });

  it("cancels waiting responses and rejects invalid permits/states", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { manager } = managerFixture({ silenceThresholdMs: 5_000 });
    manager.observeRemoteActivity({
      participantId: "participant-1",
      speech: true,
      durationMs: 20,
    });
    const candidate = response();
    await expect(
      manager.beginSpeaking({ ...candidate, permitId: randomUUID() }),
    ).rejects.toMatchObject({ code: "MEETING_TURN_PERMIT_INVALID" });
    await manager.beginThinking(candidate);
    const controller = new AbortController();
    const waiting = manager.requestTurn(candidate, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({
      code: "MEETING_TURN_CANCELLED",
    });
    await manager.stop();
    expect(manager.state).toBe("listening");
    await expect(manager.beginThinking(response())).rejects.toMatchObject({
      code: "MEETING_TURN_STATE_INVALID",
    });
  });
});

describe("meeting turn integration with audio playback", () => {
  it("interrupts Mounir after sustained remote speech and processes the new turn", async () => {
    const meetingId = randomUUID();
    const workerId = randomUUID();
    const conversationId = randomUUID();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const pcm = (amplitude: number): Uint8Array => {
      const bytes = new Uint8Array(640);
      const view = new DataView(bytes.buffer);
      for (let offset = 0; offset < bytes.byteLength; offset += 2)
        view.setInt16(offset, amplitude, true);
      return bytes;
    };
    const frame = (sequence: number, amplitude: number): MeetingAudioFrame => ({
      meetingId,
      participantId: "participant-operator",
      sequence,
      capturedAtMs: sequence * 20,
      sampleRateHz: 16_000,
      channels: 1,
      pcm16: pcm(amplitude),
      origin: "remote",
    });
    let sendStarted!: () => void;
    let playbackAborted!: () => void;
    const started = new Promise<void>((resolve) => {
      sendStarted = resolve;
    });
    const aborted = new Promise<void>((resolve) => {
      playbackAborted = resolve;
    });
    let sends = 0;
    const transport: MeetingAudioTransport = {
      receive: async function* () {
        yield frame(0, 5_000);
        yield frame(1, 5_000);
        yield frame(2, 0);
        yield frame(3, 0);
        await started;
        yield frame(4, 5_000);
        yield frame(5, 5_000);
        await aborted;
        await new Promise((resolve) => setTimeout(resolve, 0));
        yield frame(6, 5_000);
        yield frame(7, 5_000);
        yield frame(8, 0);
        yield frame(9, 0);
      },
      send: async (request) => {
        sends += 1;
        if (sends === 1) {
          sendStarted();
          await new Promise<void>((_resolve, reject) => {
            request.signal.addEventListener(
              "abort",
              () => {
                playbackAborted();
                reject(new DOMException("Interrupted", "AbortError"));
              },
              { once: true },
            );
          });
          return;
        }
        for await (const chunk of request.audio)
          expect(chunk.byteLength).toBeGreaterThan(0);
      },
    };
    const interrupted: boolean[] = [];
    let turnCount = 0;
    const turnResult = (turnId: string): VoiceTurnResult => ({
      turnId,
      workerId,
      conversationId,
      transcript: {
        transcriptionId: randomUUID(),
        workerId,
        providerId: "controlled-stt",
        text: "Meeting input",
        source: {
          kind: "meeting",
          id: meetingId,
          speakerId: "participant-operator",
        },
        segments: [],
      },
      response: { runId: randomUUID(), text: "Meeting response" },
      audio: {
        speechId: randomUUID(),
        workerId,
        providerId: "controlled-tts",
        voiceId: "mounir-default",
        language: "en-US",
        contentType: "audio/ogg",
        format: "opus",
        stream: (async function* () {
          yield Uint8Array.from([1, 2, 3]);
        })(),
      },
    });
    const turns = {
      start: async (): Promise<VoiceTurnHandle> => {
        turnCount += 1;
        const id = randomUUID();
        return {
          id,
          workerId,
          conversationId,
          status: "speaking",
          result: Promise.resolve(turnResult(id)),
          interrupt: async () => {
            interrupted.push(true);
            return true;
          },
        };
      },
    };
    const manager = new MeetingTurnManager(bus, {
      meetingId,
      workerId,
      silenceThresholdMs: 0,
      interruptionSpeechMs: 40,
    });
    const pipeline = new MeetingAudioPipeline(
      transport,
      new EnergyVoiceActivityDetector({ rmsThreshold: 0.02 }),
      turns,
      bus,
      {
        minSpeechFrames: 2,
        endSilenceFrames: 2,
        echoGuardMs: 0,
        turnArbiter: manager,
      },
    );
    const session = pipeline.start({
      meetingId,
      workerId,
      workerParticipantId: "participant-mounir",
      conversationId,
      voice: {
        id: "mounir-default",
        language: "en-US",
        settings: {
          style: "professional",
          tone: "serious",
          stability: 0.8,
          speed: 1.1,
          pitch: 0,
        },
      },
    });
    await session.done;
    expect(turnCount).toBe(2);
    expect(sends).toBe(2);
    expect(interrupted).toEqual([true]);
    expect(
      events.filter(({ type }) => type === "meeting.audio.interrupted"),
    ).toHaveLength(1);
    expect(manager.state).toBe("listening");
  });
});
