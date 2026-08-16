import { randomUUID } from "node:crypto";
import { createDomainEvent, type EventBus } from "@1122/events";
import type { VoiceTurnHandle } from "@1122/voice-conversation";
import type {
  MeetingAudioFrame,
  MeetingAudioPipelineOptions,
  MeetingAudioSessionHandle,
  MeetingAudioSessionStatus,
  MeetingAudioTransport,
  MeetingTurnPermit,
  MeetingVoiceTurnPort,
  StartMeetingAudioSessionInput,
  VoiceActivityDetector,
  VoiceActivityDecision,
} from "./contracts.js";
import { MeetingAudioError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

interface ParticipantBuffer {
  readonly participantId: string;
  candidate: MeetingAudioFrame[];
  frames: MeetingAudioFrame[];
  speechFrames: number;
  silenceFrames: number;
  active: boolean;
  durationMs: number;
  lastSequence?: number;
}

interface Utterance {
  readonly id: string;
  readonly participantId: string;
  readonly frames: readonly MeetingAudioFrame[];
  readonly durationMs: number;
}

interface MutableSessionHandle extends MeetingAudioSessionHandle {
  status: MeetingAudioSessionStatus;
}

interface Session {
  readonly input: StartMeetingAudioSessionInput;
  readonly controller: AbortController;
  readonly handle: MutableSessionHandle;
  readonly resolve: () => void;
  readonly reject: (error: MeetingAudioError) => void;
  readonly participants: Map<string, ParticipantBuffer>;
  readonly queue: Utterance[];
  processing?: Promise<void>;
  currentTurn?: VoiceTurnHandle;
  currentPlayback?: AbortController;
  currentPermit?: MeetingTurnPermit;
  interruptionParticipantId?: string;
  speaking: boolean;
  suppressUntil: number;
  settled: boolean;
}

function frameDurationMs(frame: MeetingAudioFrame): number {
  return (
    (frame.pcm16.byteLength / 2 / frame.channels / frame.sampleRateHz) * 1_000
  );
}

function validateInput(input: StartMeetingAudioSessionInput): void {
  if (
    !UUID.test(input.meetingId) ||
    !UUID.test(input.workerId) ||
    !UUID.test(input.conversationId) ||
    !ID.test(input.workerParticipantId)
  )
    throw new MeetingAudioError(
      "MEETING_AUDIO_VALIDATION",
      "Meeting audio session input is invalid",
    );
}

function validateFrame(frame: MeetingAudioFrame, meetingId: string): void {
  if (
    frame.meetingId !== meetingId ||
    !ID.test(frame.participantId) ||
    !Number.isSafeInteger(frame.sequence) ||
    frame.sequence < 0 ||
    !Number.isFinite(frame.capturedAtMs) ||
    frame.capturedAtMs < 0 ||
    ![8_000, 12_000, 16_000, 24_000, 48_000].includes(frame.sampleRateHz) ||
    (frame.channels !== 1 && frame.channels !== 2) ||
    !(frame.pcm16 instanceof Uint8Array) ||
    frame.pcm16.byteLength === 0 ||
    frame.pcm16.byteLength % (2 * frame.channels) !== 0 ||
    (frame.origin !== "remote" && frame.origin !== "local-loopback")
  )
    throw new MeetingAudioError(
      "MEETING_AUDIO_FRAME_INVALID",
      "Meeting audio frame is invalid",
    );
}

export class MeetingAudioPipeline {
  private readonly sessions = new Map<string, Session>();
  private readonly minSpeechFrames: number;
  private readonly endSilenceFrames: number;
  private readonly maxUtteranceMs: number;
  private readonly maxQueuedUtterances: number;
  private readonly echoGuardMs: number;
  private readonly clock: () => number;

  constructor(
    private readonly transport: MeetingAudioTransport,
    private readonly vad: VoiceActivityDetector,
    private readonly voiceTurns: MeetingVoiceTurnPort,
    private readonly events: EventBus,
    private readonly options: MeetingAudioPipelineOptions = {},
  ) {
    this.minSpeechFrames = options.minSpeechFrames ?? 2;
    this.endSilenceFrames = options.endSilenceFrames ?? 3;
    this.maxUtteranceMs = options.maxUtteranceMs ?? 60_000;
    this.maxQueuedUtterances = options.maxQueuedUtterances ?? 8;
    this.echoGuardMs = options.echoGuardMs ?? 250;
    this.clock = options.clock ?? (() => performance.now());
    if (
      !Number.isInteger(this.minSpeechFrames) ||
      this.minSpeechFrames < 1 ||
      this.minSpeechFrames > 100 ||
      !Number.isInteger(this.endSilenceFrames) ||
      this.endSilenceFrames < 1 ||
      this.endSilenceFrames > 1_000 ||
      !Number.isFinite(this.maxUtteranceMs) ||
      this.maxUtteranceMs < 100 ||
      this.maxUtteranceMs > 300_000 ||
      !Number.isInteger(this.maxQueuedUtterances) ||
      this.maxQueuedUtterances < 1 ||
      this.maxQueuedUtterances > 1_000 ||
      !Number.isFinite(this.echoGuardMs) ||
      this.echoGuardMs < 0 ||
      this.echoGuardMs > 10_000
    )
      throw new MeetingAudioError(
        "MEETING_AUDIO_VALIDATION",
        "Meeting audio pipeline options are invalid",
      );
  }

  start(input: StartMeetingAudioSessionInput): MeetingAudioSessionHandle {
    validateInput(input);
    if (this.sessions.has(input.meetingId))
      throw new MeetingAudioError(
        "MEETING_AUDIO_ALREADY_ACTIVE",
        "Meeting audio session is already active",
      );
    let resolve!: () => void;
    let reject!: (error: MeetingAudioError) => void;
    const done = new Promise<void>((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    const controller = new AbortController();
    const handle: MutableSessionHandle = {
      meetingId: input.meetingId,
      workerId: input.workerId,
      status: "receiving",
      done,
      stop: () => this.stop(input.meetingId, input.workerId),
    };
    const session: Session = {
      input: Object.freeze({ ...input }),
      controller,
      handle,
      resolve,
      reject,
      participants: new Map(),
      queue: [],
      speaking: false,
      suppressUntil: 0,
      settled: false,
    };
    this.sessions.set(input.meetingId, session);
    void this.consume(session);
    return handle;
  }

  async stop(meetingId: string, workerId: string): Promise<boolean> {
    const session = this.sessions.get(meetingId);
    if (!session || session.input.workerId !== workerId) return false;
    if (session.settled) return false;
    session.handle.status = "stopping";
    session.controller.abort();
    session.currentPlayback?.abort();
    session.queue.length = 0;
    await session.currentTurn?.interrupt().catch(() => undefined);
    await this.options.turnArbiter?.stop().catch(() => undefined);
    await session.processing?.catch(() => undefined);
    this.finish(session, "stopped");
    return true;
  }

  private async consume(session: Session): Promise<void> {
    await this.publish(session, "meeting.audio.receiving");
    try {
      for await (const frame of this.transport.receive({
        meetingId: session.input.meetingId,
        workerId: session.input.workerId,
        signal: session.controller.signal,
      })) {
        if (session.controller.signal.aborted) break;
        validateFrame(frame, session.input.meetingId);
        if (this.isOwnOrLoopback(session, frame)) {
          await this.publish(session, "meeting.audio.dropped", {
            participantId: frame.participantId,
            reason: "feedback_guard",
          });
          continue;
        }
        const decision = this.vad.analyze(frame);
        const durationMs = frameDurationMs(frame);
        const turnDecision = this.options.turnArbiter?.observeRemoteActivity({
          participantId: frame.participantId,
          speech: decision.speech,
          durationMs,
        });
        if (session.speaking) {
          if (turnDecision?.interrupt) {
            session.interruptionParticipantId = frame.participantId;
            this.interruptPlayback(session);
          } else {
            await this.publish(session, "meeting.audio.dropped", {
              participantId: frame.participantId,
              reason: "active_playback",
            });
            continue;
          }
        }
        if (this.clock() < session.suppressUntil) {
          await this.publish(session, "meeting.audio.dropped", {
            participantId: frame.participantId,
            reason: "feedback_tail",
          });
          continue;
        }
        this.acceptFrame(session, frame, decision, durationMs);
      }
      for (const participant of session.participants.values())
        this.flush(session, participant);
      await session.processing;
      if (!session.settled) this.finish(session, "stopped");
    } catch (error) {
      if (session.controller.signal.aborted) {
        if (!session.settled) this.finish(session, "stopped");
        return;
      }
      this.finish(
        session,
        "failed",
        error instanceof MeetingAudioError
          ? error
          : new MeetingAudioError(
              "MEETING_AUDIO_TRANSPORT_FAILED",
              "Meeting audio transport failed",
              true,
            ),
      );
    }
  }

  private isOwnOrLoopback(session: Session, frame: MeetingAudioFrame): boolean {
    return (
      frame.origin === "local-loopback" ||
      frame.participantId === session.input.workerParticipantId
    );
  }

  private acceptFrame(
    session: Session,
    frame: MeetingAudioFrame,
    decision: VoiceActivityDecision,
    duration: number,
  ): void {
    let participant = session.participants.get(frame.participantId);
    if (!participant) {
      participant = {
        participantId: frame.participantId,
        candidate: [],
        frames: [],
        speechFrames: 0,
        silenceFrames: 0,
        active: false,
        durationMs: 0,
      };
      session.participants.set(frame.participantId, participant);
    }
    if (
      participant.lastSequence !== undefined &&
      frame.sequence <= participant.lastSequence
    )
      throw new MeetingAudioError(
        "MEETING_AUDIO_SEQUENCE_INVALID",
        "Meeting audio frame sequence is not increasing",
      );
    participant.lastSequence = frame.sequence;
    if (!participant.active) {
      if (!decision.speech) {
        participant.candidate = [];
        participant.speechFrames = 0;
        return;
      }
      participant.candidate.push(frame);
      participant.speechFrames += 1;
      if (participant.speechFrames < this.minSpeechFrames) return;
      participant.active = true;
      participant.frames = participant.candidate;
      participant.durationMs = participant.frames.reduce(
        (sum, value) => sum + frameDurationMs(value),
        0,
      );
      participant.candidate = [];
      return;
    }
    participant.frames.push(frame);
    participant.durationMs += duration;
    participant.silenceFrames = decision.speech
      ? 0
      : participant.silenceFrames + 1;
    if (
      participant.silenceFrames >= this.endSilenceFrames ||
      participant.durationMs >= this.maxUtteranceMs
    )
      this.flush(session, participant);
  }

  private flush(session: Session, participant: ParticipantBuffer): void {
    if (!participant.active || participant.frames.length === 0) {
      this.resetParticipant(participant);
      return;
    }
    const utterance: Utterance = Object.freeze({
      id: randomUUID(),
      participantId: participant.participantId,
      frames: Object.freeze([...participant.frames]),
      durationMs: participant.durationMs,
    });
    this.resetParticipant(participant);
    if (session.queue.length >= this.maxQueuedUtterances) {
      void this.publish(session, "meeting.audio.dropped", {
        participantId: utterance.participantId,
        reason: "queue_full",
      });
      return;
    }
    session.queue.push(utterance);
    void this.publish(session, "meeting.audio.utterance", {
      participantId: utterance.participantId,
      durationMs: Math.round(utterance.durationMs),
    });
    if (!session.processing) {
      session.processing = this.process(session).finally(() => {
        session.processing = undefined;
      });
    }
  }

  private resetParticipant(participant: ParticipantBuffer): void {
    participant.candidate = [];
    participant.frames = [];
    participant.speechFrames = 0;
    participant.silenceFrames = 0;
    participant.active = false;
    participant.durationMs = 0;
  }

  private async process(session: Session): Promise<void> {
    while (!session.controller.signal.aborted) {
      const utterance = session.queue.shift();
      if (!utterance) return;
      const operatorId =
        session.input.participantOperatorId?.(utterance.participantId) ??
        `meeting:${utterance.participantId}`;
      try {
        const response = {
          responseId: utterance.id,
          participantId: utterance.participantId,
        };
        await this.options.turnArbiter?.beginThinking(response);
        const turn = await this.voiceTurns.start({
          workerId: session.input.workerId,
          conversationId: session.input.conversationId,
          operatorId,
          audio: (async function* () {
            for (const frame of utterance.frames) yield frame.pcm16;
          })(),
          mediaType: "audio/L16",
          source: {
            kind: "meeting",
            id: session.input.meetingId,
            speakerId: utterance.participantId,
          },
          voice: session.input.voice,
          ...(session.input.language
            ? { language: session.input.language }
            : {}),
          ...(session.input.sttProviderId
            ? { sttProviderId: session.input.sttProviderId }
            : {}),
          ...(session.input.ttsProviderId
            ? { ttsProviderId: session.input.ttsProviderId }
            : {}),
          ...(session.input.audioFormat
            ? { audioFormat: session.input.audioFormat }
            : {}),
        });
        session.currentTurn = turn;
        const result = await turn.result;
        if (session.controller.signal.aborted) return;
        const permit = await this.options.turnArbiter?.requestTurn(
          response,
          session.controller.signal,
        );
        if (permit) {
          session.currentPermit = permit;
          await this.options.turnArbiter?.beginSpeaking(permit);
        }
        session.speaking = true;
        await this.publish(session, "meeting.audio.sending", {
          participantId: utterance.participantId,
          turnId: result.turnId,
        });
        const playback = new AbortController();
        session.currentPlayback = playback;
        const abortPlayback = () => playback.abort();
        session.controller.signal.addEventListener("abort", abortPlayback, {
          once: true,
        });
        let outcome: "completed" | "interrupted" | "failed" = "failed";
        try {
          await this.transport.send({
            meetingId: session.input.meetingId,
            workerId: session.input.workerId,
            turnId: result.turnId,
            participantId: utterance.participantId,
            contentType: result.audio.contentType,
            format: result.audio.format,
            audio: result.audio.stream,
            signal: playback.signal,
          });
          outcome = "completed";
        } catch (error) {
          if (playback.signal.aborted && !session.controller.signal.aborted) {
            outcome = "interrupted";
            await this.publish(session, "meeting.audio.interrupted", {
              participantId:
                session.interruptionParticipantId ?? utterance.participantId,
              turnId: result.turnId,
            });
          } else {
            throw error;
          }
        } finally {
          session.controller.signal.removeEventListener("abort", abortPlayback);
          session.currentPlayback = undefined;
          session.interruptionParticipantId = undefined;
          session.speaking = false;
          session.suppressUntil = this.clock() + this.echoGuardMs;
          if (permit) {
            await this.options.turnArbiter?.finishSpeaking(permit, outcome);
            session.currentPermit = undefined;
          }
        }
        if (outcome === "completed")
          await this.publish(session, "meeting.audio.sent", {
            participantId: utterance.participantId,
            turnId: result.turnId,
          });
      } catch (error) {
        if (session.controller.signal.aborted) return;
        throw error instanceof MeetingAudioError
          ? error
          : new MeetingAudioError(
              "MEETING_AUDIO_TURN_FAILED",
              "Meeting voice turn failed",
              true,
            );
      } finally {
        session.currentTurn = undefined;
      }
    }
  }

  private finish(
    session: Session,
    status: "stopped" | "failed",
    error?: MeetingAudioError,
  ): void {
    if (session.settled) return;
    session.settled = true;
    session.handle.status = status;
    this.sessions.delete(session.input.meetingId);
    void this.options.turnArbiter?.stop().catch(() => undefined);
    if (error) session.reject(error);
    else session.resolve();
  }

  private publish(
    session: Session,
    type:
      | "meeting.audio.receiving"
      | "meeting.audio.utterance"
      | "meeting.audio.sending"
      | "meeting.audio.sent"
      | "meeting.audio.interrupted"
      | "meeting.audio.dropped",
    extra: Record<string, string | number> = {},
  ): Promise<void> {
    const identity = {
      workerId: session.input.workerId,
      meetingId: session.input.meetingId,
    };
    const common = {
      subject: { kind: "meeting" as const, id: session.input.meetingId },
      correlation: identity,
    };
    switch (type) {
      case "meeting.audio.receiving":
        return this.events.publish(
          createDomainEvent({ type, ...common, data: identity }),
        );
      case "meeting.audio.utterance":
        return this.events.publish(
          createDomainEvent({
            type,
            ...common,
            data: {
              ...identity,
              participantId: String(extra.participantId),
              durationMs: Number(extra.durationMs),
            },
          }),
        );
      case "meeting.audio.sending":
      case "meeting.audio.sent":
      case "meeting.audio.interrupted":
        return this.events.publish(
          createDomainEvent({
            type,
            ...common,
            data: {
              ...identity,
              participantId: String(extra.participantId),
              turnId: String(extra.turnId),
            },
          }),
        );
      case "meeting.audio.dropped":
        return this.events.publish(
          createDomainEvent({
            type,
            ...common,
            data: {
              ...identity,
              participantId: String(extra.participantId),
              reason: String(extra.reason),
            },
          }),
        );
    }
  }

  private interruptPlayback(session: Session): void {
    session.currentPlayback?.abort();
    void session.currentTurn?.interrupt().catch(() => undefined);
  }
}
