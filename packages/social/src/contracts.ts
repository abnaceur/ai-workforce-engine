export interface SocialTarget {
  readonly accountId: string;
  readonly channels?: readonly string[];
}

export interface PublishPostRequest {
  readonly target: SocialTarget;
  readonly text: string;
  readonly mediaUrls?: readonly string[];
  readonly idempotencyKey: string;
}

export interface PublishVideoRequest {
  readonly target: SocialTarget;
  readonly videoUrl: string;
  readonly title?: string;
  readonly caption: string;
  readonly idempotencyKey: string;
}

export interface SchedulePostRequest {
  readonly kind: "post" | "video";
  readonly scheduledAt: string;
  readonly post?: PublishPostRequest;
  readonly video?: PublishVideoRequest;
  readonly idempotencyKey: string;
}

export interface DeletePostRequest {
  readonly target: SocialTarget;
  readonly externalPostId: string;
  readonly idempotencyKey: string;
}

export interface GetAnalyticsRequest {
  readonly target: SocialTarget;
  readonly externalPostId: string;
}

export interface PublicationReceipt {
  readonly providerId: string;
  readonly externalPostId: string;
  readonly url?: string;
  readonly publishedAt: string;
  readonly idempotencyKey: string;
}

export interface ScheduleReceipt {
  readonly providerId: string;
  readonly externalScheduleId: string;
  readonly scheduledAt: string;
  readonly idempotencyKey: string;
}

export interface DeleteReceipt {
  readonly providerId: string;
  readonly externalPostId: string;
  readonly deletedAt: string;
}

export interface SocialAnalytics {
  readonly providerId: string;
  readonly externalPostId: string;
  readonly measuredAt: string;
  readonly metrics: Readonly<Record<string, number>>;
}

export interface SocialProviderDescriptor {
  readonly id: string;
  readonly displayName: string;
  readonly supportsScheduling: boolean;
  readonly supportsDelete: boolean;
  readonly supportsAnalytics: boolean;
}

export interface SocialPublishingProvider {
  readonly descriptor: SocialProviderDescriptor;
  publishPost(
    request: PublishPostRequest,
    signal: AbortSignal,
  ): Promise<PublicationReceipt>;
  publishVideo(
    request: PublishVideoRequest,
    signal: AbortSignal,
  ): Promise<PublicationReceipt>;
  schedulePost(
    request: SchedulePostRequest,
    signal: AbortSignal,
  ): Promise<ScheduleReceipt>;
  deletePost(
    request: DeletePostRequest,
    signal: AbortSignal,
  ): Promise<DeleteReceipt>;
  getAnalytics(
    request: GetAnalyticsRequest,
    signal: AbortSignal,
  ): Promise<SocialAnalytics>;
}

export interface SocialProviderSelection<Request> {
  readonly providerId: string;
  readonly request: Request;
}

export interface SocialPublishToolInput {
  readonly providerId: string;
  readonly kind: "post" | "video";
  readonly post?: PublishPostRequest;
  readonly video?: PublishVideoRequest;
}
