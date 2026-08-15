import { randomUUID } from "node:crypto";
import {
  createDomainEvent,
  type AnyDomainEvent,
  type EventBus,
} from "@1122/events";
import { classifySTTProviderFailure, SpeechError } from "./errors.js";
import type {
  SpeechRecognitionHandle,
  SpeechRecognitionInput,
  SpeechRecognitionStatus,
  STTProvider,
  TranscriptResult,
} from "./stt-contracts.js";
import {
  normalizeRecognitionInput,
  normalizeTranscriptResult,
  type NormalizedRecognitionInput,
} from "./stt-validation.js";

export interface SpeechRecognitionServiceOptions {
  readonly providers: readonly STTProvider[];
  readonly defaultProviderId: string;
  readonly maxConcurrency?: number;
  readonly maxQueued?: number;
  readonly timeoutMs?: number;
  readonly maxAudioBytes?: number;
}

interface MutableRecognitionHandle extends SpeechRecognitionHandle {
  status: SpeechRecognitionStatus;
}
interface RecognitionJob {
  readonly id: string;
  readonly input: NormalizedRecognitionInput;
  readonly controller: AbortController;
  readonly handle: MutableRecognitionHandle;
  readonly resolve: (result: TranscriptResult) => void;
  readonly reject: (error: SpeechError) => void;
  status: SpeechRecognitionStatus;
  settled: boolean;
  active: boolean;
  timeout?: ReturnType<typeof setTimeout>;
}

function supportsMedia(provider: STTProvider, mediaType: string): boolean {
  return provider.descriptor.mediaTypes.some(
    (supported) =>
      supported === "audio/*" || supported.toLowerCase() === mediaType,
  );
}

function validProvider(provider: STTProvider): boolean {
  const descriptor = provider.descriptor;
  return (
    /^[a-z0-9][a-z0-9._-]*$/i.test(descriptor.id) &&
    descriptor.id.length <= 100 &&
    typeof descriptor.supportsStreaming === "boolean" &&
    typeof descriptor.supportsTimestamps === "boolean" &&
    typeof descriptor.supportsSpeakerLabels === "boolean" &&
    descriptor.mediaTypes.length > 0 &&
    descriptor.mediaTypes.every(
      (mediaType) =>
        mediaType === "audio/*" ||
        /^audio\/[a-z0-9][a-z0-9.+-]*$/i.test(mediaType),
    )
  );
}

export class SpeechRecognitionService {
  private readonly providers = new Map<string, STTProvider>();
  private readonly queued: RecognitionJob[] = [];
  private readonly jobs = new Map<string, RecognitionJob>();
  private readonly maxConcurrency: number;
  private readonly maxQueued: number;
  private readonly timeoutMs: number;
  private readonly maxAudioBytes: number;
  private active = 0;

  constructor(
    private readonly events: EventBus,
    private readonly options: SpeechRecognitionServiceOptions,
  ) {
    for (const provider of options.providers) {
      if (!validProvider(provider))
        throw new SpeechError(
          "STT_VALIDATION",
          "Speech recognition provider descriptor is invalid",
        );
      if (this.providers.has(provider.descriptor.id))
        throw new SpeechError(
          "STT_VALIDATION",
          "Speech recognition provider ids must be unique",
        );
      this.providers.set(provider.descriptor.id, provider);
    }
    if (!this.providers.has(options.defaultProviderId))
      throw new SpeechError(
        "STT_PROVIDER_NOT_FOUND",
        "Default speech recognition provider is not registered",
      );
    this.maxConcurrency = options.maxConcurrency ?? 2;
    this.maxQueued = options.maxQueued ?? 100;
    this.timeoutMs = options.timeoutMs ?? 300_000;
    this.maxAudioBytes = options.maxAudioBytes ?? 100 * 1024 * 1024;
    if (
      !Number.isInteger(this.maxConcurrency) ||
      this.maxConcurrency < 1 ||
      this.maxConcurrency > 32 ||
      !Number.isInteger(this.maxQueued) ||
      this.maxQueued < 1 ||
      this.maxQueued > 10_000 ||
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1_000 ||
      this.timeoutMs > 1_800_000 ||
      !Number.isSafeInteger(this.maxAudioBytes) ||
      this.maxAudioBytes < 1_024 ||
      this.maxAudioBytes > 1_073_741_824
    )
      throw new SpeechError(
        "STT_VALIDATION",
        "Speech recognition queue settings are invalid",
      );
  }

  transcribe(input: SpeechRecognitionInput): SpeechRecognitionHandle {
    const normalized = normalizeRecognitionInput(input, this.maxAudioBytes);
    if (this.queued.length >= this.maxQueued)
      throw new SpeechError(
        "STT_QUEUE_FULL",
        "Speech recognition queue is full",
        true,
      );
    const id = randomUUID();
    let resolve!: (result: TranscriptResult) => void;
    let reject!: (error: SpeechError) => void;
    const result = new Promise<TranscriptResult>((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    const handle: MutableRecognitionHandle = {
      id,
      workerId: normalized.workerId,
      status: "queued",
      result,
      cancel: () => this.cancel(id),
    };
    const job: RecognitionJob = {
      id,
      input: normalized,
      controller: new AbortController(),
      handle,
      resolve,
      reject,
      status: "queued",
      settled: false,
      active: false,
    };
    this.jobs.set(id, job);
    this.queued.push(job);
    this.pump();
    return handle;
  }

  async cancel(id: string): Promise<boolean> {
    const job = this.jobs.get(id);
    if (!job || ["completed", "failed", "cancelled"].includes(job.status))
      return false;
    job.controller.abort();
    await this.finish(
      job,
      "cancelled",
      new SpeechError("STT_CANCELLED", "Speech recognition was cancelled"),
    );
    return true;
  }

  private pump(): void {
    while (this.active < this.maxConcurrency) {
      const job = this.queued.shift();
      if (!job) return;
      if (job.settled) continue;
      job.active = true;
      this.active += 1;
      void this.start(job);
    }
  }

  private async start(job: RecognitionJob): Promise<void> {
    const providerId = job.input.providerId ?? this.options.defaultProviderId;
    const provider = this.providers.get(providerId);
    if (!provider) {
      await this.finish(
        job,
        "failed",
        new SpeechError(
          "STT_PROVIDER_NOT_FOUND",
          "Speech recognition provider is not registered",
        ),
      );
      return;
    }
    if (!supportsMedia(provider, job.input.mediaType)) {
      await this.finish(
        job,
        "failed",
        new SpeechError(
          "STT_MEDIA_UNSUPPORTED",
          "Speech recognition provider does not support the audio media type",
        ),
      );
      return;
    }
    this.setStatus(job, "transcribing");
    job.timeout = setTimeout(() => {
      job.controller.abort();
      void this.finish(
        job,
        "failed",
        new SpeechError("STT_TIMEOUT", "Speech recognition timed out", true),
      );
    }, this.timeoutMs);
    await this.publish("transcription.started", job);
    try {
      const result = await provider.transcribe({
        transcriptionId: job.id,
        audio: this.boundedAudio(job),
        mediaType: job.input.mediaType,
        ...(job.input.byteLength === undefined
          ? {}
          : { byteLength: job.input.byteLength }),
        ...(job.input.language ? { language: job.input.language } : {}),
        source: job.input.source,
        timestamps:
          job.input.timestamps && provider.descriptor.supportsTimestamps,
        speakerLabels:
          job.input.speakerLabels && provider.descriptor.supportsSpeakerLabels,
        signal: job.controller.signal,
      });
      if (job.settled) return;
      const normalized = normalizeTranscriptResult(result, {
        transcriptionId: job.id,
        workerId: job.input.workerId,
        providerId,
        source: job.input.source,
      });
      await this.finish(job, "completed");
      job.resolve(normalized);
    } catch (error) {
      if (job.settled) return;
      const classified = job.controller.signal.aborted
        ? new SpeechError("STT_CANCELLED", "Speech recognition was cancelled")
        : classifySTTProviderFailure(error);
      await this.finish(
        job,
        classified.code === "STT_CANCELLED" ? "cancelled" : "failed",
        classified,
      );
    }
  }

  private async *boundedAudio(job: RecognitionJob): AsyncGenerator<Uint8Array> {
    let size = 0;
    for await (const chunk of job.input.audio) {
      if (job.controller.signal.aborted)
        throw new SpeechError(
          "STT_CANCELLED",
          "Speech recognition was cancelled",
        );
      if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0)
        throw new SpeechError(
          "STT_VALIDATION",
          "Audio stream contains an invalid chunk",
        );
      size += chunk.byteLength;
      if (size > this.maxAudioBytes)
        throw new SpeechError(
          "STT_AUDIO_LIMIT",
          "Audio exceeds the configured transcription limit",
        );
      yield chunk;
    }
    if (job.input.byteLength !== undefined && size !== job.input.byteLength)
      throw new SpeechError(
        "STT_VALIDATION",
        "Audio stream length does not match its declared size",
      );
  }

  private async finish(
    job: RecognitionJob,
    status: "completed" | "failed" | "cancelled",
    error?: SpeechError,
  ): Promise<void> {
    if (job.settled) return;
    job.settled = true;
    if (job.timeout) clearTimeout(job.timeout);
    this.setStatus(job, status);
    if (error) job.reject(error);
    await this.publish(
      status === "completed"
        ? "transcription.completed"
        : status === "cancelled"
          ? "transcription.cancelled"
          : "transcription.failed",
      job,
      error,
    );
    this.jobs.delete(job.id);
    if (!job.active) {
      const index = this.queued.indexOf(job);
      if (index >= 0) this.queued.splice(index, 1);
    } else {
      job.active = false;
      this.active -= 1;
    }
    this.pump();
  }

  private setStatus(
    job: RecognitionJob,
    status: SpeechRecognitionStatus,
  ): void {
    job.status = status;
    job.handle.status = status;
  }

  private publish(
    type:
      | "transcription.started"
      | "transcription.completed"
      | "transcription.cancelled"
      | "transcription.failed",
    job: RecognitionJob,
    error?: SpeechError,
  ): Promise<void> {
    const data =
      type === "transcription.failed"
        ? {
            workerId: job.input.workerId,
            transcriptionId: job.id,
            sourceKind: job.input.source.kind,
            errorCode: error?.code ?? "STT_PROVIDER_UNAVAILABLE",
          }
        : {
            workerId: job.input.workerId,
            transcriptionId: job.id,
            sourceKind: job.input.source.kind,
          };
    return this.events.publish(
      createDomainEvent({
        type,
        subject: { kind: "transcription", id: job.id },
        correlation: { workerId: job.input.workerId },
        data,
      } as Parameters<typeof createDomainEvent>[0]) as AnyDomainEvent,
    );
  }
}
