export type SocialPublishingErrorCode =
  | "SOCIAL_PROVIDER_INVALID"
  | "SOCIAL_PROVIDER_NOT_FOUND"
  | "SOCIAL_CAPABILITY_UNSUPPORTED"
  | "SOCIAL_REQUEST_INVALID"
  | "SOCIAL_RESPONSE_INVALID"
  | "SOCIAL_PROVIDER_FAILURE";

export class SocialPublishingError extends Error {
  constructor(
    readonly code: SocialPublishingErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "SocialPublishingError";
  }
}
