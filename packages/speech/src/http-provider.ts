import {
  AUDIO_FORMATS,
  type AudioFormat,
  type ProviderAudioResult,
  type TTSProvider,
  type TTSProviderDescriptor,
  type TTSProviderRequest,
} from "./contracts.js";
import { SpeechError } from "./errors.js";

export interface HttpTTSProviderConfig {
  readonly id: string;
  readonly endpoint: string;
  readonly apiKey?: string;
  readonly authorizationHeader?: string;
  readonly formats?: readonly AudioFormat[];
  readonly maxAudioBytes?: number;
  readonly fetch?: typeof globalThis.fetch;
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;

function validateConfig(config: HttpTTSProviderConfig): void {
  if (!PROVIDER_ID.test(config.id) || config.id.length > 100)
    throw new SpeechError("TTS_VALIDATION", "HTTP TTS provider id is invalid");
  let endpoint: URL;
  try {
    endpoint = new URL(config.endpoint);
  } catch {
    throw new SpeechError(
      "TTS_VALIDATION",
      "HTTP TTS provider endpoint is invalid",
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
      "TTS_VALIDATION",
      "HTTP TTS provider endpoint is invalid",
    );
  if (
    config.apiKey !== undefined &&
    (!config.apiKey || config.apiKey.length > 8_192)
  )
    throw new SpeechError(
      "TTS_VALIDATION",
      "HTTP TTS provider credential is invalid",
    );
  if (
    config.authorizationHeader !== undefined &&
    (!config.authorizationHeader.trim() ||
      /[\r\n]/.test(config.authorizationHeader))
  )
    throw new SpeechError(
      "TTS_VALIDATION",
      "HTTP TTS authorization header is invalid",
    );
  if (
    config.maxAudioBytes !== undefined &&
    (!Number.isSafeInteger(config.maxAudioBytes) ||
      config.maxAudioBytes < 1_024 ||
      config.maxAudioBytes > 104_857_600)
  )
    throw new SpeechError("TTS_VALIDATION", "HTTP TTS audio limit is invalid");
}

function statusError(status: number): SpeechError {
  if (status === 401 || status === 403)
    return new SpeechError(
      "TTS_PROVIDER_AUTH",
      "Speech provider rejected its credential",
    );
  if (status === 429)
    return new SpeechError(
      "TTS_PROVIDER_RATE_LIMIT",
      "Speech provider rate limit was reached",
      true,
    );
  if (status >= 500)
    return new SpeechError(
      "TTS_PROVIDER_UNAVAILABLE",
      "Speech provider is unavailable",
      true,
    );
  return new SpeechError(
    "TTS_PROVIDER_RESPONSE",
    "Speech provider rejected the synthesis request",
  );
}

function numericHeader(value: string | null): number | undefined {
  if (value === null) return undefined;
  if (!/^\d+(?:\.\d+)?$/.test(value))
    throw new SpeechError(
      "TTS_PROVIDER_RESPONSE",
      "Speech provider returned invalid audio metadata",
    );
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new SpeechError(
      "TTS_PROVIDER_RESPONSE",
      "Speech provider returned invalid audio metadata",
    );
  return parsed;
}

function visemeHeader(value: string | null): ProviderAudioResult["visemes"] {
  if (value === null) return undefined;
  if (value.length > 32_768)
    throw new SpeechError(
      "TTS_PROVIDER_RESPONSE",
      "Speech provider returned excessive viseme metadata",
    );
  try {
    return JSON.parse(value) as ProviderAudioResult["visemes"];
  } catch {
    throw new SpeechError(
      "TTS_PROVIDER_RESPONSE",
      "Speech provider returned invalid viseme metadata",
    );
  }
}

export class HttpTTSProvider implements TTSProvider {
  readonly descriptor: TTSProviderDescriptor;
  private readonly fetch: typeof globalThis.fetch;
  private readonly maxAudioBytes: number;

  constructor(private readonly config: HttpTTSProviderConfig) {
    validateConfig(config);
    const formats = Object.freeze([
      ...(config.formats ?? ["mp3", "opus", "wav"]),
    ]);
    if (
      formats.length === 0 ||
      new Set(formats).size !== formats.length ||
      formats.some((format) => !AUDIO_FORMATS.includes(format))
    )
      throw new SpeechError(
        "TTS_VALIDATION",
        "HTTP TTS provider formats are invalid",
      );
    this.descriptor = Object.freeze({
      id: config.id,
      supportsStreaming: true,
      formats,
    });
    this.fetch = config.fetch ?? globalThis.fetch;
    this.maxAudioBytes = config.maxAudioBytes ?? 25 * 1024 * 1024;
  }

  async synthesize(request: TTSProviderRequest): Promise<ProviderAudioResult> {
    const authorization =
      this.config.authorizationHeader ??
      (this.config.apiKey ? `Bearer ${this.config.apiKey}` : undefined);
    let response: Response;
    try {
      response = await this.fetch(this.config.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "audio/*, application/octet-stream",
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify({
          speechId: request.speechId,
          text: request.text,
          voice: request.voice,
          format: request.format,
          stream: true,
        }),
        signal: request.signal,
      });
    } catch {
      if (request.signal.aborted)
        throw new SpeechError(
          "TTS_CANCELLED",
          "Speech synthesis was cancelled",
        );
      throw new SpeechError(
        "TTS_PROVIDER_UNAVAILABLE",
        "Speech provider is unavailable",
        true,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw statusError(response.status);
    }
    if (!response.body)
      throw new SpeechError(
        "TTS_PROVIDER_RESPONSE",
        "Speech provider returned no audio stream",
      );
    const contentType =
      response.headers
        .get("content-type")
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase() ?? "";
    if (
      !contentType.startsWith("audio/") &&
      contentType !== "application/octet-stream"
    )
      throw new SpeechError(
        "TTS_PROVIDER_RESPONSE",
        "Speech provider returned an invalid content type",
      );
    const lengthHeader = response.headers.get("content-length");
    const byteLength =
      lengthHeader && /^\d+$/.test(lengthHeader)
        ? Number(lengthHeader)
        : undefined;
    const durationMs = numericHeader(
      response.headers.get("x-1122-audio-duration-ms"),
    );
    const visemes = visemeHeader(response.headers.get("x-1122-visemes"));
    if (byteLength !== undefined && byteLength > this.maxAudioBytes) {
      await response.body.cancel();
      throw new SpeechError(
        "TTS_AUDIO_LIMIT",
        "Speech provider audio exceeds the configured limit",
      );
    }
    const reader = response.body.getReader();
    const maxBytes = this.maxAudioBytes;
    async function* stream(): AsyncGenerator<Uint8Array> {
      let received = 0;
      let completed = false;
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) {
            completed = true;
            return;
          }
          received += next.value.byteLength;
          if (received > maxBytes) {
            await reader.cancel();
            throw new SpeechError(
              "TTS_AUDIO_LIMIT",
              "Speech provider audio exceeds the configured limit",
            );
          }
          yield next.value;
        }
      } finally {
        if (!completed) await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    }
    return Object.freeze({
      contentType,
      format: request.format,
      stream: stream(),
      ...(byteLength === undefined ? {} : { byteLength }),
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(visemes === undefined ? {} : { visemes }),
    });
  }
}
