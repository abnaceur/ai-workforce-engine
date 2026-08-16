export type MeetingAudioErrorCode =
  | "MEETING_AUDIO_VALIDATION"
  | "MEETING_AUDIO_ALREADY_ACTIVE"
  | "MEETING_AUDIO_NOT_FOUND"
  | "MEETING_AUDIO_FRAME_INVALID"
  | "MEETING_AUDIO_SEQUENCE_INVALID"
  | "MEETING_AUDIO_TRANSPORT_FAILED"
  | "MEETING_AUDIO_TURN_FAILED";

export class MeetingAudioError extends Error {
  constructor(
    readonly code: MeetingAudioErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "MeetingAudioError";
  }
}
