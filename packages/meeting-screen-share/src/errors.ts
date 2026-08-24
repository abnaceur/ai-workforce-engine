export type MeetingScreenShareErrorCode =
  | "MEETING_SCREEN_CONFIG_INVALID"
  | "MEETING_SCREEN_TARGET_DENIED"
  | "MEETING_SCREEN_SOURCE_FAILED"
  | "MEETING_SCREEN_FRAME_INVALID";

export class MeetingScreenShareError extends Error {
  constructor(
    readonly code: MeetingScreenShareErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "MeetingScreenShareError";
  }
}
