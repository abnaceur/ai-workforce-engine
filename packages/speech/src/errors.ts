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
  | "TTS_AUDIO_LIMIT";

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
