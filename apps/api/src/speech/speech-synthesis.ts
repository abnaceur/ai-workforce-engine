import type { AppConfig } from "@1122/config";

export interface WebSpeechSynthesisConfiguration {
  readonly providerId?: string;
  readonly endpoint?: string;
  readonly apiKey?: string;
  readonly timeoutMs: number;
  readonly maxAudioBytes: number;
  readonly voiceId: string;
}

export interface WebSpeechSynthesisStatus {
  readonly providerId?: string;
  readonly configured: boolean;
  readonly ready: boolean;
  readonly voiceId: string;
  readonly voices: readonly SpeechVoice[];
  readonly message: string;
}

export interface SpeechVoice {
  readonly id: string;
  readonly description: string;
}

export interface SynthesizedSpeech {
  readonly audio: Uint8Array;
  readonly contentType: string;
  readonly providerId: string;
  readonly voiceId: string;
}

export class WebSpeechSynthesisError extends Error {
  constructor(
    readonly code:
      | "TTS_NOT_CONFIGURED"
      | "TTS_TEXT_INVALID"
      | "TTS_VOICE_INVALID"
      | "TTS_PROVIDER_UNAVAILABLE"
      | "TTS_PROVIDER_RESPONSE"
      | "TTS_AUDIO_LIMIT",
    message: string,
  ) {
    super(message);
    this.name = "WebSpeechSynthesisError";
  }
}

export function webSpeechSynthesisConfiguration(
  config: AppConfig["speech"]["tts"],
): WebSpeechSynthesisConfiguration {
  return Object.freeze({
    ...(config.providerId ? { providerId: config.providerId } : {}),
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
    timeoutMs: Math.min(config.timeoutMs, 120_000),
    maxAudioBytes: 25 * 1024 * 1024,
    voiceId: "bm_george",
  });
}

export class WebSpeechSynthesisService {
  constructor(
    private readonly configuration: WebSpeechSynthesisConfiguration,
    private readonly requestFetch: typeof fetch = globalThis.fetch,
  ) {}

  async status(): Promise<WebSpeechSynthesisStatus> {
    const { endpoint, providerId, voiceId } = this.configuration;
    if (!endpoint || !providerId)
      return Object.freeze({
        configured: false,
        ready: false,
        voiceId,
        voices: [],
        message: "Server voice synthesis is not configured.",
      });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const response = await this.requestFetch(readinessUrl(endpoint), {
        headers: this.authorizationHeaders(),
        signal: controller.signal,
      });
      await response.body?.cancel();
      return Object.freeze({
        providerId,
        configured: true,
        ready: response.ok,
        voiceId,
        voices: response.ok ? await this.listVoices() : [],
        message: response.ok
          ? "Moneer's server voice is ready."
          : "Moneer's server voice is starting.",
      });
    } catch {
      return Object.freeze({
        providerId,
        configured: true,
        ready: false,
        voiceId,
        voices: [],
        message: "Moneer's server voice is starting.",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async synthesize(
    text: unknown,
    requestedVoiceId?: unknown,
  ): Promise<SynthesizedSpeech> {
    const { endpoint, providerId } = this.configuration;
    const voiceId = requestedVoiceId
      ? selectableVoiceId(requestedVoiceId)
      : this.configuration.voiceId;
    if (!endpoint || !providerId)
      throw new WebSpeechSynthesisError(
        "TTS_NOT_CONFIGURED",
        "Server voice synthesis is not configured",
      );
    if (typeof text !== "string" || !text.trim() || text.length > 4_096)
      throw new WebSpeechSynthesisError(
        "TTS_TEXT_INVALID",
        "Speech text must contain between 1 and 4096 characters",
      );
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.configuration.timeoutMs,
    );
    try {
      const response = await this.requestFetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "audio/mpeg, audio/*",
          ...this.authorizationHeaders(),
        },
        body: JSON.stringify({
          model: "tts-1",
          input: text.trim(),
          voice: voiceId,
          response_format: "mp3",
          speed: 0.96,
          volume_multiplier: 1.15,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new WebSpeechSynthesisError(
          response.status >= 500
            ? "TTS_PROVIDER_UNAVAILABLE"
            : "TTS_PROVIDER_RESPONSE",
          "The voice provider rejected Moneer's response",
        );
      }
      const contentType =
        response.headers
          .get("content-type")
          ?.split(";", 1)[0]
          ?.trim()
          .toLowerCase() ?? "";
      if (!contentType.startsWith("audio/")) {
        await response.body?.cancel();
        throw new WebSpeechSynthesisError(
          "TTS_PROVIDER_RESPONSE",
          "The voice provider returned invalid audio",
        );
      }
      const declaredLength = response.headers.get("content-length");
      if (
        declaredLength &&
        /^\d+$/u.test(declaredLength) &&
        Number(declaredLength) > this.configuration.maxAudioBytes
      ) {
        await response.body?.cancel();
        throw new WebSpeechSynthesisError(
          "TTS_AUDIO_LIMIT",
          "The generated voice response is too large",
        );
      }
      const audio = new Uint8Array(await response.arrayBuffer());
      if (audio.byteLength === 0)
        throw new WebSpeechSynthesisError(
          "TTS_PROVIDER_RESPONSE",
          "The voice provider returned empty audio",
        );
      if (audio.byteLength > this.configuration.maxAudioBytes)
        throw new WebSpeechSynthesisError(
          "TTS_AUDIO_LIMIT",
          "The generated voice response is too large",
        );
      return Object.freeze({ audio, contentType, providerId, voiceId });
    } catch (error) {
      if (error instanceof WebSpeechSynthesisError) throw error;
      throw new WebSpeechSynthesisError(
        "TTS_PROVIDER_UNAVAILABLE",
        "Moneer's server voice is unavailable",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private authorizationHeaders(): Record<string, string> {
    return this.configuration.apiKey
      ? { authorization: `Bearer ${this.configuration.apiKey}` }
      : {};
  }

  private async listVoices(): Promise<readonly SpeechVoice[]> {
    if (!this.configuration.endpoint) return [];
    try {
      const response = await this.requestFetch(
        voiceCatalogUrl(this.configuration.endpoint),
        { headers: this.authorizationHeaders() },
      );
      if (!response.ok) return [];
      const payload = (await response.json()) as {
        readonly voices?: readonly unknown[];
      };
      if (!Array.isArray(payload.voices)) return [];
      return payload.voices
        .flatMap((entry): SpeechVoice[] => {
          if (typeof entry === "string") {
            try {
              return [{ id: selectableVoiceId(entry), description: entry }];
            } catch {
              return [];
            }
          }
          if (!entry || typeof entry !== "object") return [];
          const voice = entry as {
            readonly id?: unknown;
            readonly description?: unknown;
            readonly name?: unknown;
          };
          try {
            const id = selectableVoiceId(voice.id);
            return [
              {
                id,
                description:
                  typeof voice.description === "string"
                    ? voice.description.slice(0, 120)
                    : typeof voice.name === "string"
                      ? voice.name.slice(0, 120)
                      : id,
              },
            ];
          } catch {
            return [];
          }
        })
        .slice(0, 100);
    } catch {
      return [];
    }
  }
}

function readinessUrl(endpoint: string): string {
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/audio\/speech\/?$/u, "/models");
  return url.toString();
}

function voiceCatalogUrl(endpoint: string): string {
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/audio\/speech\/?$/u, "/voices");
  return url.toString();
}

export function selectableVoiceId(value: unknown): string {
  if (typeof value !== "string")
    throw new WebSpeechSynthesisError(
      "TTS_VOICE_INVALID",
      "A valid voice must be selected",
    );
  const voiceId = value.trim().toLowerCase();
  if (
    voiceId.length > 64 ||
    !/^(?:[abefhijpz][fm]_[a-z0-9]+|alloy|echo|fable|onyx|nova|shimmer|ash|coral|sage|verse|ballad|marin|cedar)$/u.test(
      voiceId,
    )
  )
    throw new WebSpeechSynthesisError(
      "TTS_VOICE_INVALID",
      "A valid voice must be selected",
    );
  return voiceId;
}
