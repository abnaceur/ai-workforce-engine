export type JitsiAdapterErrorCode =
  | "JITSI_VALIDATION"
  | "JITSI_ORIGIN_DENIED"
  | "JITSI_CREDENTIAL_UNAVAILABLE"
  | "JITSI_CONNECTION_NOT_FOUND"
  | "JITSI_PERMISSION_DENIED"
  | "JITSI_BROWSER_UNAVAILABLE"
  | "JITSI_PAGE_UNAVAILABLE"
  | "JITSI_API_UNAVAILABLE"
  | "JITSI_CONFERENCE_UNAVAILABLE"
  | "JITSI_JOIN_FAILED"
  | "JITSI_OPERATION_FAILED";

export class JitsiAdapterError extends Error {
  constructor(
    readonly code: JitsiAdapterErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "JitsiAdapterError";
  }
}
