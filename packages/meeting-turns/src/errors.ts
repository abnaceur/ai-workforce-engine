export type MeetingTurnErrorCode =
  | "MEETING_TURN_VALIDATION"
  | "MEETING_TURN_QUEUE_FULL"
  | "MEETING_TURN_STATE_INVALID"
  | "MEETING_TURN_PERMIT_INVALID"
  | "MEETING_TURN_CANCELLED";

export class MeetingTurnError extends Error {
  constructor(
    readonly code: MeetingTurnErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "MeetingTurnError";
  }
}
