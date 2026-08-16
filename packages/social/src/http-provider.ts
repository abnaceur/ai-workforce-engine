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
  SocialProviderDescriptor,
  SocialPublishingProvider,
} from "./contracts.js";
import { SocialPublishingError } from "./errors.js";
import { validateDescriptor } from "./validation.js";

export interface HttpSocialProviderOptions {
  readonly descriptor: SocialProviderDescriptor;
  readonly baseUrl: string;
  readonly bearerToken: string;
  readonly timeoutMs?: number;
  readonly allowInsecureLocalhost?: boolean;
  readonly fetch?: typeof fetch;
}

type Operation =
  | "publish-post"
  | "publish-video"
  | "schedule-post"
  | "delete-post"
  | "analytics";

/**
 * Credential-owning adapter for provider gateways (including a Postiz gateway).
 * Tokens stay in this adapter and are never part of worker-visible requests.
 */
export class HttpSocialPublishingProvider implements SocialPublishingProvider {
  readonly descriptor: SocialProviderDescriptor;
  private readonly baseUrl: string;
  private readonly bearerToken: string;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: HttpSocialProviderOptions) {
    validateDescriptor(options.descriptor);
    let parsed: URL;
    try {
      parsed = new URL(options.baseUrl);
    } catch {
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_INVALID",
        "Social provider base URL is invalid",
      );
    }
    const insecureLocal =
      options.allowInsecureLocalhost === true &&
      parsed.protocol === "http:" &&
      ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !insecureLocal)
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_INVALID",
        "Social provider base URL must use HTTPS",
      );
    if (!options.bearerToken || options.bearerToken.length < 16)
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_INVALID",
        "Social provider credential is invalid",
      );
    this.timeoutMs = options.timeoutMs ?? 30_000;
    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1_000 ||
      this.timeoutMs > 300_000
    )
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_INVALID",
        "Social provider timeout is invalid",
      );
    this.descriptor = Object.freeze({ ...options.descriptor });
    this.baseUrl = parsed.toString().replace(/\/$/, "");
    this.bearerToken = options.bearerToken;
    this.fetcher = options.fetch ?? fetch;
  }

  publishPost(
    request: PublishPostRequest,
    signal: AbortSignal,
  ): Promise<PublicationReceipt> {
    return this.call("publish-post", request, signal);
  }

  publishVideo(
    request: PublishVideoRequest,
    signal: AbortSignal,
  ): Promise<PublicationReceipt> {
    return this.call("publish-video", request, signal);
  }

  schedulePost(
    request: SchedulePostRequest,
    signal: AbortSignal,
  ): Promise<ScheduleReceipt> {
    return this.call("schedule-post", request, signal);
  }

  deletePost(
    request: DeletePostRequest,
    signal: AbortSignal,
  ): Promise<DeleteReceipt> {
    return this.call("delete-post", request, signal);
  }

  getAnalytics(
    request: GetAnalyticsRequest,
    signal: AbortSignal,
  ): Promise<SocialAnalytics> {
    return this.call("analytics", request, signal);
  }

  private async call<Result>(
    operation: Operation,
    request: unknown,
    signal: AbortSignal,
  ): Promise<Result> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), this.timeoutMs);
    const combined = AbortSignal.any([signal, timeout.signal]);
    try {
      const response = await this.fetcher(`${this.baseUrl}/v1/${operation}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.bearerToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
        signal: combined,
      });
      if (!response.ok)
        throw new SocialPublishingError(
          "SOCIAL_PROVIDER_FAILURE",
          `Social provider request failed with status ${response.status}`,
          response.status === 408 ||
            response.status === 429 ||
            response.status >= 500,
        );
      const value: unknown = await response.json();
      if (typeof value !== "object" || value === null || Array.isArray(value))
        throw new SocialPublishingError(
          "SOCIAL_RESPONSE_INVALID",
          "Social provider returned a non-object response",
        );
      return value as Result;
    } catch (error) {
      if (error instanceof SocialPublishingError) throw error;
      if (signal.aborted) throw error;
      throw new SocialPublishingError(
        "SOCIAL_PROVIDER_FAILURE",
        timeout.signal.aborted
          ? "Social provider request timed out"
          : "Social provider request failed",
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
