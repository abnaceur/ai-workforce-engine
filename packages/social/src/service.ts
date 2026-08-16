import type {
  DeletePostRequest,
  DeleteReceipt,
  GetAnalyticsRequest,
  PublicationReceipt,
  PublishPostRequest,
  PublishVideoRequest,
  SchedulePostRequest,
  ScheduleReceipt,
  SocialAnalytics,
  SocialProviderSelection,
} from "./contracts.js";
import { SocialPublishingError } from "./errors.js";
import type { SocialProviderRegistry } from "./registry.js";
import {
  validateAnalytics,
  validateAnalyticsRequest,
  validateDelete,
  validatePost,
  validatePublicationReceipt,
  validateSchedule,
  validateVideo,
} from "./validation.js";

export class SocialPublishingService {
  constructor(private readonly providers: SocialProviderRegistry) {}

  async publishPost(
    input: SocialProviderSelection<PublishPostRequest>,
    signal: AbortSignal,
  ): Promise<PublicationReceipt> {
    validatePost(input.request);
    const result = await this.providers
      .resolve(input.providerId)
      .publishPost(input.request, signal);
    validatePublicationReceipt(result, input.providerId);
    return Object.freeze({ ...result });
  }

  async publishVideo(
    input: SocialProviderSelection<PublishVideoRequest>,
    signal: AbortSignal,
  ): Promise<PublicationReceipt> {
    validateVideo(input.request);
    const result = await this.providers
      .resolve(input.providerId)
      .publishVideo(input.request, signal);
    validatePublicationReceipt(result, input.providerId);
    return Object.freeze({ ...result });
  }

  async schedulePost(
    input: SocialProviderSelection<SchedulePostRequest>,
    signal: AbortSignal,
    now = new Date(),
  ): Promise<ScheduleReceipt> {
    validateSchedule(input.request, now);
    const provider = this.providers.resolve(input.providerId);
    if (!provider.descriptor.supportsScheduling)
      throw new SocialPublishingError(
        "SOCIAL_CAPABILITY_UNSUPPORTED",
        "Social provider does not support scheduling",
      );
    const result = await provider.schedulePost(input.request, signal);
    if (
      result.providerId !== input.providerId ||
      !result.externalScheduleId ||
      result.idempotencyKey !== input.request.idempotencyKey ||
      !Number.isFinite(new Date(result.scheduledAt).getTime())
    )
      throw new SocialPublishingError(
        "SOCIAL_RESPONSE_INVALID",
        "Social provider returned an invalid schedule receipt",
      );
    return Object.freeze({ ...result });
  }

  async deletePost(
    input: SocialProviderSelection<DeletePostRequest>,
    signal: AbortSignal,
  ): Promise<DeleteReceipt> {
    validateDelete(input.request);
    const provider = this.providers.resolve(input.providerId);
    if (!provider.descriptor.supportsDelete)
      throw new SocialPublishingError(
        "SOCIAL_CAPABILITY_UNSUPPORTED",
        "Social provider does not support deletion",
      );
    const result = await provider.deletePost(input.request, signal);
    if (
      result.providerId !== input.providerId ||
      result.externalPostId !== input.request.externalPostId ||
      !Number.isFinite(new Date(result.deletedAt).getTime())
    )
      throw new SocialPublishingError(
        "SOCIAL_RESPONSE_INVALID",
        "Social provider returned an invalid deletion receipt",
      );
    return Object.freeze({ ...result });
  }

  async getAnalytics(
    input: SocialProviderSelection<GetAnalyticsRequest>,
    signal: AbortSignal,
  ): Promise<SocialAnalytics> {
    validateAnalyticsRequest(input.request);
    const provider = this.providers.resolve(input.providerId);
    if (!provider.descriptor.supportsAnalytics)
      throw new SocialPublishingError(
        "SOCIAL_CAPABILITY_UNSUPPORTED",
        "Social provider does not support analytics",
      );
    const result = await provider.getAnalytics(input.request, signal);
    validateAnalytics(result, input.providerId);
    return Object.freeze({ ...result, metrics: Object.freeze(result.metrics) });
  }
}
