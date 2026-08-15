import type {
  ProviderTranscriptResult,
  STTProvider,
  STTProviderDescriptor,
  STTProviderRequest,
} from "./stt-contracts.js";
import { SpeechError } from "./errors.js";

export interface HttpSTTProviderConfig {
  readonly id: string;
  readonly endpoint: string;
  readonly apiKey?: string;
  readonly authorizationHeader?: string;
  readonly mediaTypes?: readonly string[];
  readonly maxResponseBytes?: number;
  readonly supportsTimestamps?: boolean;
  readonly supportsSpeakerLabels?: boolean;
  readonly fetch?: typeof globalThis.fetch;
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;
const MEDIA_TYPE = /^(?:audio\/[a-z0-9][a-z0-9.+-]*|audio\/\*)$/i;

function validateConfig(config: HttpSTTProviderConfig): URL {
  if (!PROVIDER_ID.test(config.id) || config.id.length > 100)
    throw new SpeechError("STT_VALIDATION", "HTTP STT provider id is invalid");
  let endpoint: URL;
  try {
    endpoint = new URL(config.endpoint);
  } catch {
    throw new SpeechError(
      "STT_VALIDATION",
      "HTTP STT provider endpoint is invalid",
    );
  }
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new SpeechError(
      "STT_VALIDATION",
      "HTTP STT provider endpoint is invalid",
    );
  if (
    config.apiKey !== undefined &&
    (!config.apiKey || config.apiKey.length > 8_192)
  )
    throw new SpeechError(
      "STT_VALIDATION",
      "HTTP STT provider credential is invalid",
    );
  if (
    config.authorizationHeader !== undefined &&
    (!config.authorizationHeader.trim() ||
      /[\r\n]/.test(config.authorizationHeader))
  )
    throw new SpeechError(
      "STT_VALIDATION",
      "HTTP STT authorization header is invalid",
    );
  if (
    config.maxResponseBytes !== undefined &&
    (!Number.isSafeInteger(config.maxResponseBytes) ||
      config.maxResponseBytes < 1_024 ||
      config.maxResponseBytes > 16_777_216)
  )
    throw new SpeechError(
      "STT_VALIDATION",
      "HTTP STT response limit is invalid",
    );
  const mediaTypes = config.mediaTypes ?? ["audio/*"];
  if (
    mediaTypes.length === 0 ||
    new Set(mediaTypes).size !== mediaTypes.length ||
    mediaTypes.some((type) => !MEDIA_TYPE.test(type) || type.length > 100)
  )
    throw new SpeechError("STT_VALIDATION", "HTTP STT media types are invalid");
  return endpoint;
}

function statusError(status: number): SpeechError {
  if (status === 401 || status === 403)
    return new SpeechError(
      "STT_PROVIDER_AUTH",
      "Speech recognition provider rejected its credential",
    );
  if (status === 429)
    return new SpeechError(
      "STT_PROVIDER_RATE_LIMIT",
      "Speech recognition provider rate limit was reached",
      true,
    );
  if (status >= 500)
    return new SpeechError(
      "STT_PROVIDER_UNAVAILABLE",
      "Speech recognition provider is unavailable",
      true,
    );
  return new SpeechError(
    "STT_PROVIDER_RESPONSE",
    "Speech recognition provider rejected the request",
  );
}

function audioBody(
  audio: AsyncIterable<Uint8Array>,
): ReadableStream<Uint8Array> {
  const iterator = audio[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

export class HttpSTTProvider implements STTProvider {
  readonly descriptor: STTProviderDescriptor;
  private readonly fetch: typeof globalThis.fetch;
  private readonly maxResponseBytes: number;

  constructor(private readonly config: HttpSTTProviderConfig) {
    validateConfig(config);
    this.descriptor = Object.freeze({
      id: config.id,
      supportsStreaming: true,
      supportsTimestamps: config.supportsTimestamps ?? true,
      supportsSpeakerLabels: config.supportsSpeakerLabels ?? true,
      mediaTypes: Object.freeze([...(config.mediaTypes ?? ["audio/*"])]),
    });
    this.fetch = config.fetch ?? globalThis.fetch;
    this.maxResponseBytes = config.maxResponseBytes ?? 4 * 1024 * 1024;
  }

  async transcribe(
    request: STTProviderRequest,
  ): Promise<ProviderTranscriptResult> {
    const authorization =
      this.config.authorizationHeader ??
      (this.config.apiKey ? `Bearer ${this.config.apiKey}` : undefined);
    const headers: Record<string, string> = {
      "content-type": request.mediaType,
      accept: "application/json",
      "x-1122-transcription-id": request.transcriptionId,
      "x-1122-source-kind": request.source.kind,
      "x-1122-source-id": request.source.id,
      "x-1122-timestamps": String(request.timestamps),
      "x-1122-speaker-labels": String(request.speakerLabels),
      ...(request.language ? { "x-1122-language": request.language } : {}),
      ...(request.source.speakerId
        ? { "x-1122-speaker-id": request.source.speakerId }
        : {}),
      ...(request.byteLength === undefined
        ? {}
        : { "content-length": String(request.byteLength) }),
      ...(authorization ? { authorization } : {}),
    };
    let response: Response;
    try {
      const init: RequestInit & { duplex: "half" } = {
        method: "POST",
        headers,
        body: audioBody(request.audio),
        signal: request.signal,
        duplex: "half",
      };
      response = await this.fetch(this.config.endpoint, init);
    } catch {
      if (request.signal.aborted)
        throw new SpeechError(
          "STT_CANCELLED",
          "Speech recognition was cancelled",
        );
      throw new SpeechError(
        "STT_PROVIDER_UNAVAILABLE",
        "Speech recognition provider is unavailable",
        true,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw statusError(response.status);
    }
    if (
      !response.body ||
      !response.headers
        .get("content-type")
        ?.toLowerCase()
        .startsWith("application/json")
    )
      throw new SpeechError(
        "STT_PROVIDER_RESPONSE",
        "Speech recognition provider returned an invalid response",
      );
    const declared = response.headers.get("content-length");
    if (
      declared &&
      /^\d+$/.test(declared) &&
      Number(declared) > this.maxResponseBytes
    ) {
      await response.body.cancel();
      throw new SpeechError(
        "STT_PROVIDER_RESPONSE",
        "Speech recognition response exceeds its configured limit",
      );
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > this.maxResponseBytes) {
          await reader.cancel();
          throw new SpeechError(
            "STT_PROVIDER_RESPONSE",
            "Speech recognition response exceeds its configured limit",
          );
        }
        chunks.push(next.value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(
        new TextDecoder().decode(body),
      ) as ProviderTranscriptResult;
    } catch {
      throw new SpeechError(
        "STT_PROVIDER_RESPONSE",
        "Speech recognition provider returned invalid JSON",
      );
    }
  }
}
