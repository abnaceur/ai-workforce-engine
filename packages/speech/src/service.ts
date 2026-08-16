import { randomUUID } from "node:crypto";
import { VISEMES, type VisemeCue } from "@1122/avatar-protocol";
import {
  createDomainEvent,
  type AnyDomainEvent,
  type EventBus,
  type EventType,
} from "@1122/events";
import type {
  AudioResult,
  ProviderAudioResult,
  SpeechSynthesisHandle,
  SpeechSynthesisInput,
  SpeechSynthesisStatus,
  TTSProvider,
} from "./contracts.js";
import { classifyProviderFailure, SpeechError } from "./errors.js";
import { normalizeSynthesisInput } from "./validation.js";

export interface SpeechSynthesisServiceOptions {
  readonly providers: readonly TTSProvider[];
  readonly defaultProviderId: string;
  readonly maxConcurrency?: number;
  readonly maxQueued?: number;
  readonly timeoutMs?: number;
}

interface Job {
  readonly id: string;
  readonly input: ReturnType<typeof normalizeSynthesisInput>;
  readonly controller: AbortController;
  readonly handle: MutableHandle;
  readonly resolve: (result: AudioResult) => void;
  readonly reject: (error: SpeechError) => void;
  status: SpeechSynthesisStatus;
  settled: boolean;
  active: boolean;
  terminalError?: SpeechError;
  timeout?: ReturnType<typeof setTimeout>;
}

interface MutableHandle extends SpeechSynthesisHandle {
  status: SpeechSynthesisStatus;
}

function normalizeVisemes(
  input: readonly VisemeCue[] | undefined,
  durationMs: number | undefined,
): readonly VisemeCue[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 10_000)
    throw new SpeechError(
      "TTS_PROVIDER_RESPONSE",
      "Speech provider returned invalid viseme metadata",
    );
  let previousStart = -1;
  return Object.freeze(
    input.map((cue) => {
      if (
        !cue ||
        !VISEMES.includes(cue.viseme) ||
        !Number.isFinite(cue.startMs) ||
        !Number.isFinite(cue.endMs) ||
        cue.startMs < 0 ||
        cue.endMs <= cue.startMs ||
        cue.startMs < previousStart ||
        cue.endMs > 3_600_000 ||
        (durationMs !== undefined && cue.endMs > durationMs + 250) ||
        (cue.weight !== undefined &&
          (!Number.isFinite(cue.weight) || cue.weight < 0 || cue.weight > 1))
      )
        throw new SpeechError(
          "TTS_PROVIDER_RESPONSE",
          "Speech provider returned invalid viseme metadata",
        );
      previousStart = cue.startMs;
      return Object.freeze({ ...cue });
    }),
  );
}

export class SpeechSynthesisService {
  private readonly providers = new Map<string, TTSProvider>();
  private readonly queued: Job[] = [];
  private readonly jobs = new Map<string, Job>();
  private readonly maxConcurrency: number;
  private readonly maxQueued: number;
  private readonly timeoutMs: number;
  private active = 0;

  constructor(
    private readonly events: EventBus,
    private readonly options: SpeechSynthesisServiceOptions,
  ) {
    for (const provider of options.providers) {
      if (this.providers.has(provider.descriptor.id))
        throw new SpeechError(
          "TTS_VALIDATION",
          "Speech provider ids must be unique",
        );
      this.providers.set(provider.descriptor.id, provider);
    }
    if (!this.providers.has(options.defaultProviderId))
      throw new SpeechError(
        "TTS_PROVIDER_NOT_FOUND",
        "Default speech provider is not registered",
      );
    this.maxConcurrency = options.maxConcurrency ?? 1;
    this.maxQueued = options.maxQueued ?? 100;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    if (
      !Number.isInteger(this.maxConcurrency) ||
      this.maxConcurrency < 1 ||
      this.maxConcurrency > 32 ||
      !Number.isInteger(this.maxQueued) ||
      this.maxQueued < 1 ||
      this.maxQueued > 10_000 ||
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1_000 ||
      this.timeoutMs > 900_000
    )
      throw new SpeechError(
        "TTS_VALIDATION",
        "Speech queue settings are invalid",
      );
  }

  synthesize(input: SpeechSynthesisInput): SpeechSynthesisHandle {
    const normalized = normalizeSynthesisInput(input);
    if (this.queued.length >= this.maxQueued)
      throw new SpeechError(
        "TTS_QUEUE_FULL",
        "Speech synthesis queue is full",
        true,
      );
    const id = randomUUID();
    let resolve!: (result: AudioResult) => void;
    let reject!: (error: SpeechError) => void;
    const result = new Promise<AudioResult>((accept, decline) => {
      resolve = accept;
      reject = decline;
    });
    const handle: MutableHandle = {
      id,
      workerId: normalized.workerId,
      status: "queued",
      result,
      cancel: () => this.cancel(id),
    };
    const job: Job = {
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
      new SpeechError("TTS_CANCELLED", "Speech synthesis was cancelled"),
    );
    return true;
  }

  private pump(): void {
    while (this.active < this.maxConcurrency) {
      const job = this.queued.shift();
      if (!job) return;
      if (job.settled) continue;
      this.active += 1;
      job.active = true;
      void this.start(job);
    }
  }

  private async start(job: Job): Promise<void> {
    const providerId = job.input.providerId ?? this.options.defaultProviderId;
    const provider = this.providers.get(providerId);
    if (!provider) {
      await this.finish(
        job,
        "failed",
        new SpeechError(
          "TTS_PROVIDER_NOT_FOUND",
          "Speech provider is not registered",
        ),
      );
      return;
    }
    if (!provider.descriptor.formats.includes(job.input.format)) {
      await this.finish(
        job,
        "failed",
        new SpeechError(
          "TTS_FORMAT_UNSUPPORTED",
          "Speech provider does not support the requested audio format",
        ),
      );
      return;
    }
    this.setStatus(job, "synthesizing");
    job.timeout = setTimeout(() => {
      job.controller.abort();
      void this.finish(
        job,
        "failed",
        new SpeechError("TTS_TIMEOUT", "Speech synthesis timed out", true),
      );
    }, this.timeoutMs);
    await this.publish("speech.started", job);
    try {
      const provided = await provider.synthesize({
        speechId: job.id,
        text: job.input.text,
        voice: job.input.voice,
        format: job.input.format,
        signal: job.controller.signal,
      });
      if (job.settled) return;
      if (
        provided.format !== job.input.format ||
        !provided.contentType ||
        /[\r\n]/.test(provided.contentType) ||
        !provided.stream ||
        typeof provided.stream[Symbol.asyncIterator] !== "function" ||
        (provided.byteLength !== undefined &&
          (!Number.isSafeInteger(provided.byteLength) ||
            provided.byteLength < 0)) ||
        (provided.durationMs !== undefined &&
          (!Number.isFinite(provided.durationMs) || provided.durationMs < 0))
      )
        throw new SpeechError(
          "TTS_PROVIDER_RESPONSE",
          "Speech provider returned invalid audio metadata",
        );
      const visemes = normalizeVisemes(provided.visemes, provided.durationMs);
      this.setStatus(job, "streaming");
      job.resolve(this.result(job, providerId, provided, visemes));
    } catch (error) {
      const classified =
        job.controller.signal.aborted &&
        !(error instanceof SpeechError && error.code === "TTS_TIMEOUT")
          ? new SpeechError("TTS_CANCELLED", "Speech synthesis was cancelled")
          : classifyProviderFailure(error);
      await this.finish(
        job,
        classified.code === "TTS_CANCELLED" ? "cancelled" : "failed",
        classified,
      );
    }
  }

  private result(
    job: Job,
    providerId: string,
    provided: ProviderAudioResult,
    visemes: readonly VisemeCue[] | undefined,
  ): AudioResult {
    const finish = (
      status: "completed" | "failed" | "cancelled",
      error?: SpeechError,
    ): Promise<void> => this.finish(job, status, error);
    async function* tracked(): AsyncGenerator<Uint8Array> {
      let completed = false;
      try {
        for await (const chunk of provided.stream) {
          if (job.controller.signal.aborted)
            throw (
              job.terminalError ??
              new SpeechError("TTS_CANCELLED", "Speech synthesis was cancelled")
            );
          if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0)
            throw new SpeechError(
              "TTS_PROVIDER_RESPONSE",
              "Speech provider returned an invalid audio chunk",
            );
          yield chunk;
        }
        await finish("completed");
        completed = true;
      } catch (error) {
        const classified = job.controller.signal.aborted
          ? (job.terminalError ??
            new SpeechError("TTS_CANCELLED", "Speech synthesis was cancelled"))
          : classifyProviderFailure(error);
        await finish(
          classified.code === "TTS_CANCELLED" ? "cancelled" : "failed",
          classified,
        );
        throw classified;
      } finally {
        if (!completed && !job.settled) {
          job.controller.abort();
          await finish(
            "cancelled",
            new SpeechError(
              "TTS_CANCELLED",
              "Speech audio stream was not fully consumed",
            ),
          );
        }
      }
    }
    return Object.freeze({
      speechId: job.id,
      workerId: job.input.workerId,
      providerId,
      voiceId: job.input.voice.id,
      language: job.input.voice.language,
      contentType: provided.contentType,
      format: provided.format,
      stream: tracked(),
      ...(provided.byteLength === undefined
        ? {}
        : { byteLength: provided.byteLength }),
      ...(provided.durationMs === undefined
        ? {}
        : { durationMs: provided.durationMs }),
      ...(visemes === undefined ? {} : { visemes }),
    });
  }

  private async finish(
    job: Job,
    status: "completed" | "failed" | "cancelled",
    error?: SpeechError,
  ): Promise<void> {
    if (job.settled) return;
    job.settled = true;
    job.terminalError = error;
    if (job.timeout) clearTimeout(job.timeout);
    this.setStatus(job, status);
    if (error) job.reject(error);
    const eventType: EventType =
      status === "completed"
        ? "speech.completed"
        : status === "cancelled"
          ? "speech.cancelled"
          : "speech.failed";
    await this.publish(eventType, job, error);
    this.jobs.delete(job.id);
    if (!job.active) {
      const queuedIndex = this.queued.indexOf(job);
      if (queuedIndex >= 0) this.queued.splice(queuedIndex, 1);
    }
    if (job.active) {
      job.active = false;
      this.active -= 1;
    }
    this.pump();
  }

  private setStatus(job: Job, status: SpeechSynthesisStatus): void {
    job.status = status;
    job.handle.status = status;
  }

  private publish(
    type:
      | "speech.started"
      | "speech.completed"
      | "speech.failed"
      | "speech.cancelled",
    job: Job,
    error?: SpeechError,
  ): Promise<void> {
    const data =
      type === "speech.failed"
        ? {
            workerId: job.input.workerId,
            speechId: job.id,
            errorCode: error?.code ?? "TTS_PROVIDER_UNAVAILABLE",
          }
        : { workerId: job.input.workerId, speechId: job.id };
    return this.events.publish(
      createDomainEvent({
        type,
        subject: { kind: "speech", id: job.id },
        correlation: { workerId: job.input.workerId },
        data,
      } as Parameters<typeof createDomainEvent>[0]) as AnyDomainEvent,
    );
  }
}

export async function collectAudio(
  result: AudioResult,
  maxBytes = 25 * 1024 * 1024,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new SpeechError(
      "TTS_VALIDATION",
      "Audio collection limit is invalid",
    );
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of result.stream) {
    size += chunk.byteLength;
    if (size > maxBytes)
      throw new SpeechError(
        "TTS_AUDIO_LIMIT",
        "Collected audio exceeds the configured limit",
      );
    chunks.push(chunk);
  }
  const audio = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    audio.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return audio;
}
