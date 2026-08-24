import type { AppConfig } from "@1122/config";

export interface SpeechTranscriptionConfiguration {
  readonly providerId?: string;
  readonly endpoint?: string;
  readonly apiKey?: string;
  readonly timeoutMs: number;
  readonly maxAudioBytes: number;
}

export interface SpeechTranscriptionStatus {
  readonly providerId?: string;
  readonly configured: boolean;
  readonly ready: boolean;
  readonly message: string;
}

export class SpeechTranscriptionError extends Error {
  constructor(
    readonly code:
      | "STT_NOT_CONFIGURED"
      | "STT_AUDIO_INVALID"
      | "STT_AUDIO_LIMIT"
      | "STT_PROVIDER_UNAVAILABLE"
      | "STT_PROVIDER_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "SpeechTranscriptionError";
  }
}

export function webSpeechConfiguration(
  config: AppConfig["speech"]["stt"],
): SpeechTranscriptionConfiguration {
  return Object.freeze({
    ...(config.providerId ? { providerId: config.providerId } : {}),
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
    timeoutMs: Math.min(config.timeoutMs, 120_000),
    maxAudioBytes: Math.min(config.maxAudioBytes, 25 * 1024 * 1024),
  });
}

export class SpeechTranscriptionService {
  constructor(
    private readonly configuration: SpeechTranscriptionConfiguration,
    private readonly requestFetch: typeof fetch = globalThis.fetch,
  ) {}

  async status(): Promise<SpeechTranscriptionStatus> {
    if (!this.configuration.endpoint || !this.configuration.providerId)
      return Object.freeze({
        configured: false,
        ready: false,
        message: "Server speech recognition is not configured.",
      });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const response = await this.requestFetch(readinessUrl(this.configuration.endpoint), {
        headers: this.authorizationHeaders(),
        signal: controller.signal,
      });
      await response.body?.cancel();
      return Object.freeze({
        providerId: this.configuration.providerId,
        configured: true,
        ready: response.ok,
        message: response.ok
          ? "Server speech recognition is ready."
          : "Server speech recognition is starting.",
      });
    } catch {
      return Object.freeze({
        providerId: this.configuration.providerId,
        configured: true,
        ready: false,
        message: "Server speech recognition is starting.",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async transcribe(input: {
    readonly audio: Uint8Array;
    readonly mediaType: string;
    readonly language?: string;
  }): Promise<{ readonly text: string; readonly providerId: string }> {
    const { endpoint, providerId } = this.configuration;
    if (!endpoint || !providerId)
      throw new SpeechTranscriptionError(
        "STT_NOT_CONFIGURED",
        "Server speech recognition is not configured",
      );
    if (!/^audio\/[a-z0-9][a-z0-9.+-]*$/iu.test(input.mediaType))
      throw new SpeechTranscriptionError(
        "STT_AUDIO_INVALID",
        "Recorded audio format is invalid",
      );
    if (input.audio.byteLength < 1)
      throw new SpeechTranscriptionError(
        "STT_AUDIO_INVALID",
        "Recorded audio is empty",
      );
    if (input.audio.byteLength > this.configuration.maxAudioBytes)
      throw new SpeechTranscriptionError(
        "STT_AUDIO_LIMIT",
        "Recorded audio is too large",
      );
    const audio = input.audio.buffer.slice(
      input.audio.byteOffset,
      input.audio.byteOffset + input.audio.byteLength,
    ) as ArrayBuffer;
    const form = new FormData();
    form.append("file", new Blob([audio], { type: input.mediaType }), audioName(input.mediaType));
    form.append("model", "whisper-1");
    form.append("response_format", "json");
    if (input.language) form.append("language", input.language.split("-", 1)[0] ?? input.language);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.configuration.timeoutMs,
    );
    try {
      const response = await this.requestFetch(endpoint, {
        method: "POST",
        headers: this.authorizationHeaders(),
        body: form,
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new SpeechTranscriptionError(
          response.status >= 500
            ? "STT_PROVIDER_UNAVAILABLE"
            : "STT_PROVIDER_RESPONSE",
          "Speech recognition provider rejected the recording",
        );
      }
      const payload = (await response.json()) as { text?: unknown };
      if (typeof payload.text !== "string" || !payload.text.trim())
        throw new SpeechTranscriptionError(
          "STT_PROVIDER_RESPONSE",
          "Speech recognition provider returned no transcript",
        );
      return Object.freeze({ text: payload.text.trim(), providerId });
    } catch (error) {
      if (error instanceof SpeechTranscriptionError) throw error;
      throw new SpeechTranscriptionError(
        "STT_PROVIDER_UNAVAILABLE",
        "Server speech recognition is unavailable",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  maxAudioBytes(): number {
    return this.configuration.maxAudioBytes;
  }

  private authorizationHeaders(): Record<string, string> {
    return this.configuration.apiKey
      ? { authorization: `Bearer ${this.configuration.apiKey}` }
      : {};
  }
}

function readinessUrl(endpoint: string): string {
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/audio\/transcriptions\/?$/u, "/models");
  return url.toString();
}

function audioName(mediaType: string): string {
  if (mediaType.includes("ogg")) return "speech.ogg";
  if (mediaType.includes("mp4")) return "speech.m4a";
  if (mediaType.includes("wav")) return "speech.wav";
  return "speech.webm";
}
