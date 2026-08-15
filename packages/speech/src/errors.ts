export type SpeechErrorCode =
  | "TTS_VALIDATION"
  | "TTS_PROVIDER_NOT_FOUND"
  | "TTS_FORMAT_UNSUPPORTED"
  | "TTS_QUEUE_FULL"
  | "TTS_CANCELLED"
  | "TTS_TIMEOUT"
  | "TTS_PROVIDER_AUTH"
  | "TTS_PROVIDER_RATE_LIMIT"
  | "TTS_PROVIDER_UNAVAILABLE"
  | "TTS_PROVIDER_RESPONSE"
  | "TTS_AUDIO_LIMIT"
  | "STT_VALIDATION"
  | "STT_PROVIDER_NOT_FOUND"
  | "STT_MEDIA_UNSUPPORTED"
  | "STT_QUEUE_FULL"
  | "STT_CANCELLED"
  | "STT_TIMEOUT"
  | "STT_PROVIDER_AUTH"
  | "STT_PROVIDER_RATE_LIMIT"
  | "STT_PROVIDER_UNAVAILABLE"
  | "STT_PROVIDER_RESPONSE"
  | "STT_AUDIO_LIMIT";

export class SpeechError extends Error {
  constructor(
    readonly code: SpeechErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "SpeechError";
  }
}

export function classifyProviderFailure(error: unknown): SpeechError {
  if (error instanceof SpeechError) return error;
  if (error instanceof DOMException && error.name === "AbortError")
    return new SpeechError("TTS_CANCELLED", "Speech synthesis was cancelled");
  return new SpeechError(
    "TTS_PROVIDER_UNAVAILABLE",
    "Speech provider is unavailable",
    true,
  );
}

export function classifySTTProviderFailure(error: unknown): SpeechError {
  if (error instanceof SpeechError) return error;
  if (error instanceof DOMException && error.name === "AbortError")
    return new SpeechError("STT_CANCELLED", "Speech recognition was cancelled");
  return new SpeechError(
    "STT_PROVIDER_UNAVAILABLE",
    "Speech recognition provider is unavailable",
    true,
  );
}
