export type BrowserCapabilityErrorCode =
  | "BROWSER_POLICY_INVALID"
  | "BROWSER_REQUEST_INVALID"
  | "BROWSER_SESSION_NOT_FOUND"
  | "BROWSER_SESSION_FORBIDDEN"
  | "BROWSER_NAVIGATION_DENIED"
  | "BROWSER_NETWORK_FAILURE"
  | "BROWSER_CONTENT_LIMIT"
  | "BROWSER_ARTIFACT_LIMIT";

export class BrowserCapabilityError extends Error {
  constructor(
    readonly code: BrowserCapabilityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BrowserCapabilityError";
  }
}
