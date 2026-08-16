import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  EnergyVoiceActivityDetector,
  MeetingAudioPipeline,
  type MeetingAudioFrame,
  type MeetingAudioTransport,
} from "@1122/meeting-audio";
import type {
  StartVoiceTurnInput,
  VoiceTurnHandle,
  VoiceTurnResult,
} from "@1122/voice-conversation";
import { describe, expect, it, vi } from "vitest";

const meetingId = randomUUID();
const workerId = randomUUID();
const conversationId = randomUUID();
const runId = randomUUID();
const transcriptionId = randomUUID();

function pcm(amplitude: number, samples = 320): Uint8Array {
  const bytes = new Uint8Array(samples * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples; index += 1)
    view.setInt16(index * 2, amplitude, true);
  return bytes;
}

function frame(
  sequence: number,
  amplitude: number,
  overrides: Partial<MeetingAudioFrame> = {},
): MeetingAudioFrame {
  return {
    meetingId,
    participantId: "participant-remote",
    sequence,
    capturedAtMs: sequence * 20,
    sampleRateHz: 16_000,
    channels: 1,
    pcm16: pcm(amplitude),
    origin: "remote",
    ...overrides,
  };
}

function input() {
  return {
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
        speed: 1.15,
        pitch: 0,
      },
    },
    language: "en-US",
    audioFormat: "opus" as const,
  };
}

function result(turnId: string): VoiceTurnResult {
  return {
    turnId,
    workerId,
    conversationId,
    transcript: {
      transcriptionId,
      workerId,
      providerId: "controlled-stt",
      text: "What was decided?",
      source: {
        kind: "meeting",
        id: meetingId,
        speakerId: "participant-remote",
      },
      segments: [],
    },
    response: { runId, text: "The campaign was approved." },
    audio: {
      speechId: randomUUID(),
      workerId,
      providerId: "controlled-tts",
      voiceId: "mounir-default",
      language: "en-US",
      contentType: "audio/ogg",
      format: "opus",
      stream: (async function* () {
        yield Uint8Array.from([7, 8]);
        yield Uint8Array.from([9]);
      })(),
    },
  };
}

function handle(turnId = randomUUID()): VoiceTurnHandle {
  return {
    id: turnId,
    workerId,
    conversationId,
    status: "speaking",
    result: Promise.resolve(result(turnId)),
    interrupt: vi.fn(async () => true),
  };
}

function pipelineFixture(frames: readonly MeetingAudioFrame[]) {
  const sent: number[][] = [];
  const turns: StartVoiceTurnInput[] = [];
  const events: AnyDomainEvent[] = [];
  const bus = new InMemoryEventBus();
  bus.subscribeAll((event) => {
    events.push(event);
  });
  const transport: MeetingAudioTransport = {
    receive: async function* () {
      yield* frames;
    },
    send: async (request) => {
      const bytes: number[] = [];
      for await (const chunk of request.audio) bytes.push(...chunk);
      sent.push(bytes);
    },
  };
  const pipeline = new MeetingAudioPipeline(
    transport,
    new EnergyVoiceActivityDetector({ rmsThreshold: 0.02 }),
    {
      start: async (value) => {
        turns.push(value);
        return handle();
      },
    },
    bus,
    {
      minSpeechFrames: 2,
      endSilenceFrames: 2,
      echoGuardMs: 0,
    },
  );
  return { pipeline, turns, sent, events };
}

describe("meeting audio pipeline", () => {
  it("segments remote speech, sends it through the voice pipeline, and plays TTS", async () => {
    const fixture = pipelineFixture([
      frame(0, 0),
      frame(1, 5_000),
      frame(2, 5_000),
      frame(3, 5_000),
      frame(4, 0),
      frame(5, 0),
    ]);
    const session = fixture.pipeline.start(input());
    await session.done;
    expect(session.status).toBe("stopped");
    expect(fixture.turns).toHaveLength(1);
    expect(fixture.turns[0]).toMatchObject({
      workerId,
      conversationId,
      operatorId: "meeting:participant-remote",
      mediaType: "audio/L16",
      source: {
        kind: "meeting",
        id: meetingId,
        speakerId: "participant-remote",
      },
    });
    const recognized: number[] = [];
    for await (const chunk of fixture.turns[0]!.audio)
      recognized.push(...chunk);
    expect(recognized.length).toBe(5 * 640);
    expect(fixture.sent).toEqual([[7, 8, 9]]);
    expect(fixture.events.map(({ type }) => type)).toEqual([
      "meeting.audio.receiving",
      "meeting.audio.utterance",
      "meeting.audio.sending",
      "meeting.audio.sent",
    ]);
    expect(JSON.stringify(fixture.events)).not.toContain("campaign was");
  });

  it("drops own and loopback audio before VAD to prevent feedback", async () => {
    const fixture = pipelineFixture([
      frame(0, 5_000, { participantId: "participant-mounir" }),
      frame(1, 5_000, { origin: "local-loopback" }),
      frame(2, 5_000, { participantId: "participant-mounir" }),
      frame(3, 5_000, { origin: "local-loopback" }),
    ]);
    const session = fixture.pipeline.start(input());
    await session.done;
    expect(fixture.turns).toHaveLength(0);
    expect(
      fixture.events.filter(({ type }) => type === "meeting.audio.dropped"),
    ).toHaveLength(4);
  });

  it("suppresses remote capture while synthesized meeting audio is playing", async () => {
    let announceSend!: () => void;
    let releaseSend!: () => void;
    const sendStarted = new Promise<void>((resolve) => {
      announceSend = resolve;
    });
    const sendReleased = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const turns: StartVoiceTurnInput[] = [];
    const transport: MeetingAudioTransport = {
      receive: async function* () {
        yield frame(0, 5_000);
        yield frame(1, 5_000);
        yield frame(2, 0);
        yield frame(3, 0);
        await sendStarted;
        yield frame(4, 5_000);
        yield frame(5, 5_000);
        yield frame(6, 0);
        yield frame(7, 0);
        releaseSend();
      },
      send: async (request) => {
        announceSend();
        await sendReleased;
        for await (const chunk of request.audio)
          expect(chunk.byteLength).toBeGreaterThan(0);
      },
    };
    const pipeline = new MeetingAudioPipeline(
      transport,
      new EnergyVoiceActivityDetector({ rmsThreshold: 0.02 }),
      {
        start: async (value) => {
          turns.push(value);
          return handle();
        },
      },
      new InMemoryEventBus(),
      { minSpeechFrames: 2, endSilenceFrames: 2, echoGuardMs: 100 },
    );
    const session = pipeline.start(input());
    await session.done;
    expect(turns).toHaveLength(1);
  });

  it("rejects duplicate/out-of-order frames and allows a clean restart", async () => {
    const fixture = pipelineFixture([frame(2, 5_000), frame(2, 5_000)]);
    const session = fixture.pipeline.start(input());
    expect(() => fixture.pipeline.start(input())).toThrowError(
      expect.objectContaining({ code: "MEETING_AUDIO_ALREADY_ACTIVE" }),
    );
    await expect(session.done).rejects.toMatchObject({
      code: "MEETING_AUDIO_SEQUENCE_INVALID",
    });
    expect(session.status).toBe("failed");

    const restarted = fixture.pipeline.start(input());
    await expect(restarted.done).rejects.toMatchObject({
      code: "MEETING_AUDIO_SEQUENCE_INVALID",
    });
  });

  it("stops an open transport and is idempotent", async () => {
    const transport: MeetingAudioTransport = {
      receive: async function* ({ signal }) {
        await new Promise<void>((resolve) => {
          if (signal.aborted) resolve();
          else
            signal.addEventListener("abort", () => resolve(), { once: true });
        });
        yield* [] as MeetingAudioFrame[];
      },
      send: async () => undefined,
    };
    const pipeline = new MeetingAudioPipeline(
      transport,
      new EnergyVoiceActivityDetector(),
      { start: async () => handle() },
      new InMemoryEventBus(),
    );
    const session = pipeline.start(input());
    await expect(session.stop()).resolves.toBe(true);
    await expect(session.done).resolves.toBeUndefined();
    expect(session.status).toBe("stopped");
    await expect(session.stop()).resolves.toBe(false);
  });

  it("validates VAD and pipeline safety limits", () => {
    expect(
      () => new EnergyVoiceActivityDetector({ rmsThreshold: 0 }),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_AUDIO_VALIDATION" }),
    );
    expect(
      () =>
        new MeetingAudioPipeline(
          { receive: async function* () {}, send: async () => undefined },
          new EnergyVoiceActivityDetector(),
          { start: async () => handle() },
          new InMemoryEventBus(),
          { maxQueuedUtterances: 0 },
        ),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_AUDIO_VALIDATION" }),
    );
  });
});
