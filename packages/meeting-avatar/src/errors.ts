export type MeetingAvatarVideoErrorCode =
  | "MEETING_AVATAR_VIDEO_VALIDATION"
  | "MEETING_AVATAR_VIDEO_UNSUPPORTED"
  | "MEETING_AVATAR_VIDEO_CAPTURE_FAILED"
  | "MEETING_AVATAR_VIDEO_PUBLISH_FAILED";

export class MeetingAvatarVideoError extends Error {
  constructor(
    readonly code: MeetingAvatarVideoErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "MeetingAvatarVideoError";
  }
}
