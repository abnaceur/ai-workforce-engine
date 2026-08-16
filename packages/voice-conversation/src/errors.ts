export type VoiceConversationErrorCode =
  | "VOICE_VALIDATION"
  | "VOICE_INTERRUPTED"
  | "VOICE_REASONING_FAILED"
  | "VOICE_REASONING_RESPONSE"
  | "VOICE_AUDIO_EMPTY"
  | "VOICE_STAGE_FAILED";

export class VoiceConversationError extends Error {
  constructor(
    readonly code: VoiceConversationErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "VoiceConversationError";
  }
}

export function classifyVoiceFailure(error: unknown): VoiceConversationError {
  if (error instanceof VoiceConversationError) return error;
  if (error instanceof DOMException && error.name === "AbortError")
    return new VoiceConversationError(
      "VOICE_INTERRUPTED",
      "Voice turn was interrupted",
    );
  return new VoiceConversationError(
    "VOICE_STAGE_FAILED",
    "Voice turn stage failed",
    true,
  );
}
