import { randomUUID } from "node:crypto";
import {
  createDomainEvent,
  type AnyDomainEvent,
  type EventBus,
} from "@1122/events";
import type {
  AudioResult,
  SpeechRecognitionHandle,
  SpeechSynthesisHandle,
} from "@1122/speech";
import type {
  StartVoiceTurnInput,
  VoiceConversationStore,
  VoiceLatencyMeasurement,
  VoiceLatencySink,
  VoiceReasoningPort,
  VoiceReasoningResult,
  VoiceRecognizer,
  VoiceSynthesizer,
  VoiceTurnHandle,
  VoiceTurnResult,
  VoiceTurnStatus,
} from "./contracts.js";
import { classifyVoiceFailure, VoiceConversationError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPERATOR_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

interface MutableVoiceTurnHandle extends VoiceTurnHandle {
  status: VoiceTurnStatus;
}

interface VoiceJob {
  readonly id: string;
  readonly input: StartVoiceTurnInput;
  readonly startedAt: number;
  readonly controller: AbortController;
  readonly handle: MutableVoiceTurnHandle;
  readonly resolve: (result: VoiceTurnResult) => void;
  readonly reject: (error: VoiceConversationError) => void;
  status: VoiceTurnStatus;
  settled: boolean;
  recognition?: SpeechRecognitionHandle;
  synthesis?: SpeechSynthesisHandle;
}

export interface VoiceConversationServiceOptions {
  readonly clock?: () => number;
}

function validateInput(input: StartVoiceTurnInput): void {
  if (!UUID.test(input.workerId))
    throw new VoiceConversationError(
      "VOICE_VALIDATION",
      "Worker id must be a UUID",
    );
  if (!UUID.test(input.conversationId))
    throw new VoiceConversationError(
      "VOICE_VALIDATION",
      "Conversation id must be a UUID",
    );
  if (!OPERATOR_ID.test(input.operatorId) || input.operatorId.length > 200)
    throw new VoiceConversationError(
      "VOICE_VALIDATION",
      "Operator id is invalid",
    );
}

export class VoiceConversationService {
  private readonly active = new Map<string, VoiceJob>();
  private readonly clock: () => number;

  constructor(
    private readonly recognition: VoiceRecognizer,
    private readonly reasoning: VoiceReasoningPort,
    private readonly synthesis: VoiceSynthesizer,
    private readonly conversations: VoiceConversationStore,
    private readonly events: EventBus,
    private readonly latency: VoiceLatencySink,
    options: VoiceConversationServiceOptions = {},
  ) {
    this.clock = options.clock ?? (() => performance.now());
  }

  async start(input: StartVoiceTurnInput): Promise<VoiceTurnHandle> {
    validateInput(input);
    await this.interrupt(input.workerId);
    const id = randomUUID();
    let resolve!: (result: VoiceTurnResult) => void;
    let reject!: (error: VoiceConversationError) => void;
    const result = new Promise<VoiceTurnResult>((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    const handle: MutableVoiceTurnHandle = {
      id,
      workerId: input.workerId,
      conversationId: input.conversationId,
      status: "listening",
      result,
      interrupt: () => this.interruptTurn(id),
    };
    const job: VoiceJob = {
      id,
      input,
      startedAt: this.clock(),
      controller: new AbortController(),
      handle,
      resolve,
      reject,
      status: "listening",
      settled: false,
    };
    this.active.set(input.workerId, job);
    void this.execute(job);
    return handle;
  }

  async interrupt(workerId: string): Promise<boolean> {
    const job = this.active.get(workerId);
    return job ? this.stop(job) : false;
  }

  private async interruptTurn(turnId: string): Promise<boolean> {
    const job = [...this.active.values()].find(({ id }) => id === turnId);
    return job ? this.stop(job) : false;
  }

  private async stop(job: VoiceJob): Promise<boolean> {
    if (job.settled) return false;
    job.controller.abort();
    await Promise.allSettled([
      job.recognition?.cancel(),
      job.synthesis?.cancel(),
    ]);
    await this.finish(
      job,
      "interrupted",
      new VoiceConversationError(
        "VOICE_INTERRUPTED",
        "Voice turn was interrupted",
      ),
    );
    return true;
  }

  private async execute(job: VoiceJob): Promise<void> {
    await this.publish("voice.turn.listening", job);
    const sttStarted = this.clock();
    try {
      job.recognition = this.recognition.transcribe({
        workerId: job.input.workerId,
        audio: job.input.audio,
        mediaType: job.input.mediaType,
        ...(job.input.byteLength === undefined
          ? {}
          : { byteLength: job.input.byteLength }),
        ...(job.input.language ? { language: job.input.language } : {}),
        source: job.input.source,
        ...(job.input.sttProviderId
          ? { providerId: job.input.sttProviderId }
          : {}),
      });
      const transcript = await job.recognition.result;
      if (job.settled) return;
      await this.measure(job, "stt", this.clock() - sttStarted);
      await this.conversations.recordUserTranscript({
        workerId: job.input.workerId,
        conversationId: job.input.conversationId,
        operatorId: job.input.operatorId,
        content: transcript.text,
        transcriptionId: transcript.transcriptionId,
      });
      this.setStatus(job, "thinking");
      await this.publish("voice.turn.thinking", job);
      const reasoningStarted = this.clock();
      const response = await this.reasoning.respond({
        turnId: job.id,
        workerId: job.input.workerId,
        conversationId: job.input.conversationId,
        transcript,
        signal: job.controller.signal,
      });
      if (job.settled) return;
      this.validateResponse(response);
      await this.measure(job, "reasoning", this.clock() - reasoningStarted);
      await this.conversations.recordWorkerResponse({
        workerId: job.input.workerId,
        conversationId: job.input.conversationId,
        content: response.text,
        runId: response.runId,
      });
      const ttsStarted = this.clock();
      job.synthesis = this.synthesis.synthesize({
        workerId: job.input.workerId,
        text: response.text,
        voice: job.input.voice,
        ...(job.input.ttsProviderId
          ? { providerId: job.input.ttsProviderId }
          : {}),
        ...(job.input.audioFormat ? { format: job.input.audioFormat } : {}),
      });
      const audio = await job.synthesis.result;
      if (job.settled) return;
      this.setStatus(job, "speaking");
      await this.publish("voice.turn.speaking", job);
      job.resolve(
        Object.freeze({
          turnId: job.id,
          workerId: job.input.workerId,
          conversationId: job.input.conversationId,
          transcript,
          response,
          audio: this.trackAudio(job, audio, ttsStarted),
        }),
      );
    } catch (error) {
      if (job.settled) return;
      const classified = job.controller.signal.aborted
        ? new VoiceConversationError(
            "VOICE_INTERRUPTED",
            "Voice turn was interrupted",
          )
        : classifyVoiceFailure(error);
      await this.finish(
        job,
        classified.code === "VOICE_INTERRUPTED" ? "interrupted" : "failed",
        classified,
      );
    }
  }

  private trackAudio(
    job: VoiceJob,
    audio: AudioResult,
    ttsStarted: number,
  ): AudioResult {
    return Object.freeze({
      ...audio,
      stream: this.trackStream(job, audio.stream, ttsStarted),
    });
  }

  private async *trackStream(
    job: VoiceJob,
    source: AsyncIterable<Uint8Array>,
    ttsStarted: number,
  ): AsyncGenerator<Uint8Array> {
    let first = true;
    let completed = false;
    try {
      for await (const chunk of source) {
        if (job.settled)
          throw new VoiceConversationError(
            "VOICE_INTERRUPTED",
            "Voice turn was interrupted",
          );
        if (first) {
          first = false;
          const now = this.clock();
          await this.measure(job, "tts_first_audio", now - ttsStarted);
          await this.measure(job, "turn_first_audio", now - job.startedAt);
        }
        yield chunk;
      }
      if (first)
        throw new VoiceConversationError(
          "VOICE_AUDIO_EMPTY",
          "Speech synthesis returned no audio",
        );
      completed = true;
      await this.measure(job, "turn_total", this.clock() - job.startedAt);
      await this.finish(job, "completed");
    } catch (error) {
      if (!job.settled)
        await this.finish(job, "failed", classifyVoiceFailure(error));
      throw error;
    } finally {
      if (!completed && !job.settled) {
        await job.synthesis?.cancel();
        await this.finish(
          job,
          "interrupted",
          new VoiceConversationError(
            "VOICE_INTERRUPTED",
            "Voice playback was interrupted",
          ),
        );
      }
    }
  }

  private validateResponse(response: VoiceReasoningResult): void {
    if (
      !UUID.test(response.runId) ||
      !response.text.trim() ||
      response.text.length > 100_000
    )
      throw new VoiceConversationError(
        "VOICE_REASONING_RESPONSE",
        "Voice reasoning response is invalid",
      );
  }

  private async finish(
    job: VoiceJob,
    status: "completed" | "interrupted" | "failed",
    error?: VoiceConversationError,
  ): Promise<void> {
    if (job.settled) return;
    job.settled = true;
    this.setStatus(job, status);
    if (error) job.reject(error);
    await this.publish(
      status === "completed"
        ? "voice.turn.completed"
        : status === "interrupted"
          ? "voice.turn.interrupted"
          : "voice.turn.failed",
      job,
      error,
    );
    if (this.active.get(job.input.workerId) === job)
      this.active.delete(job.input.workerId);
  }

  private setStatus(job: VoiceJob, status: VoiceTurnStatus): void {
    job.status = status;
    job.handle.status = status;
  }

  private async measure(
    job: VoiceJob,
    metric: VoiceLatencyMeasurement["metric"],
    valueMs: number,
  ): Promise<void> {
    try {
      await this.latency.record(
        Object.freeze({
          turnId: job.id,
          workerId: job.input.workerId,
          conversationId: job.input.conversationId,
          metric,
          valueMs: Math.max(0, valueMs),
        }),
      );
    } catch {
      // Telemetry is best-effort and cannot break a user conversation.
    }
  }

  private publish(
    type:
      | "voice.turn.listening"
      | "voice.turn.thinking"
      | "voice.turn.speaking"
      | "voice.turn.completed"
      | "voice.turn.interrupted"
      | "voice.turn.failed",
    job: VoiceJob,
    error?: VoiceConversationError,
  ): Promise<void> {
    return this.events.publish(
      createDomainEvent({
        type,
        subject: { kind: "voice-turn", id: job.id },
        correlation: { workerId: job.input.workerId },
        data: {
          workerId: job.input.workerId,
          conversationId: job.input.conversationId,
          turnId: job.id,
          ...(type === "voice.turn.failed"
            ? { errorCode: error?.code ?? "VOICE_STAGE_FAILED" }
            : {}),
        },
      } as Parameters<typeof createDomainEvent>[0]) as AnyDomainEvent,
    );
  }
}
