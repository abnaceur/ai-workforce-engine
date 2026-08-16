import type {
  DeletePostRequest,
  GetAnalyticsRequest,
  PublicationReceipt,
  PublishPostRequest,
  PublishVideoRequest,
  SchedulePostRequest,
  SocialAnalytics,
  SocialProviderDescriptor,
  SocialTarget,
} from "./contracts.js";
import { SocialPublishingError } from "./errors.js";

const ID = /^[a-z0-9][a-z0-9._:-]{0,199}$/i;
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/i;

function invalid(message: string): never {
  throw new SocialPublishingError("SOCIAL_REQUEST_INVALID", message);
}

function boundedText(value: string, name: string, maximum: number): void {
  if (!value.trim() || value.length > maximum) invalid(`${name} is invalid`);
}

function url(value: string, name: string): void {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") invalid(`${name} must use HTTPS`);
  } catch {
    invalid(`${name} is invalid`);
  }
}

function id(value: string, name: string): void {
  if (!ID.test(value)) invalid(`${name} is invalid`);
}

export function validateDescriptor(value: SocialProviderDescriptor): void {
  if (
    !PROVIDER_ID.test(value.id) ||
    !value.displayName.trim() ||
    value.displayName.length > 200 ||
    typeof value.supportsScheduling !== "boolean" ||
    typeof value.supportsDelete !== "boolean" ||
    typeof value.supportsAnalytics !== "boolean"
  )
    throw new SocialPublishingError(
      "SOCIAL_PROVIDER_INVALID",
      "Social provider descriptor is invalid",
    );
}

export function validateTarget(value: SocialTarget): void {
  id(value.accountId, "Social account");
  if (
    value.channels &&
    (value.channels.length === 0 ||
      value.channels.length > 20 ||
      new Set(value.channels).size !== value.channels.length ||
      value.channels.some((channel) => !ID.test(channel)))
  )
    invalid("Social channels are invalid");
}

export function validatePost(value: PublishPostRequest): void {
  validateTarget(value.target);
  boundedText(value.text, "Post text", 20_000);
  id(value.idempotencyKey, "Idempotency key");
  if (
    value.mediaUrls &&
    (value.mediaUrls.length === 0 || value.mediaUrls.length > 20)
  )
    invalid("Post media list is invalid");
  value.mediaUrls?.forEach((value) => url(value, "Post media URL"));
}

export function validateVideo(value: PublishVideoRequest): void {
  validateTarget(value.target);
  url(value.videoUrl, "Video URL");
  boundedText(value.caption, "Video caption", 20_000);
  if (value.title !== undefined) boundedText(value.title, "Video title", 500);
  id(value.idempotencyKey, "Idempotency key");
}

export function validateSchedule(value: SchedulePostRequest, now: Date): void {
  id(value.idempotencyKey, "Idempotency key");
  const scheduledAt = new Date(value.scheduledAt);
  if (
    !Number.isFinite(scheduledAt.getTime()) ||
    scheduledAt.getTime() <= now.getTime()
  )
    invalid("Scheduled time must be in the future");
  if (value.kind === "post" && value.post && !value.video)
    validatePost(value.post);
  else if (value.kind === "video" && value.video && !value.post)
    validateVideo(value.video);
  else invalid("Scheduled content does not match its kind");
  const nestedKey =
    value.kind === "post"
      ? value.post?.idempotencyKey
      : value.video?.idempotencyKey;
  if (nestedKey !== value.idempotencyKey)
    invalid("Scheduled content idempotency key does not match");
}

export function validateDelete(value: DeletePostRequest): void {
  validateTarget(value.target);
  id(value.externalPostId, "External post ID");
  id(value.idempotencyKey, "Idempotency key");
}

export function validateAnalyticsRequest(value: GetAnalyticsRequest): void {
  validateTarget(value.target);
  id(value.externalPostId, "External post ID");
}

export function validatePublicationReceipt(
  value: PublicationReceipt,
  providerId: string,
): void {
  if (
    value.providerId !== providerId ||
    !ID.test(value.externalPostId) ||
    !ID.test(value.idempotencyKey) ||
    !Number.isFinite(new Date(value.publishedAt).getTime())
  )
    throw new SocialPublishingError(
      "SOCIAL_RESPONSE_INVALID",
      "Social provider returned an invalid publication receipt",
    );
  if (value.url !== undefined) url(value.url, "Published URL");
}

export function validateAnalytics(
  value: SocialAnalytics,
  providerId: string,
): void {
  if (
    value.providerId !== providerId ||
    !ID.test(value.externalPostId) ||
    !Number.isFinite(new Date(value.measuredAt).getTime()) ||
    Object.keys(value.metrics).length > 100 ||
    Object.values(value.metrics).some(
      (metric) => !Number.isFinite(metric) || metric < 0,
    )
  )
    throw new SocialPublishingError(
      "SOCIAL_RESPONSE_INVALID",
      "Social provider returned invalid analytics",
    );
}
