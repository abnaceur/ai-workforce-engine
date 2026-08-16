import { InMemoryEventBus } from "@1122/events";
import {
  createSocialPublishingTools,
  SocialProviderRegistry,
  SocialPublishingError,
  SocialPublishingService,
  type SocialPublishingProvider,
} from "@1122/social";
import {
  ToolExecutor,
  ToolPermissionError,
  ToolRegistry,
  type ToolAuditRecord,
} from "@1122/tools";
import { describe, expect, it } from "vitest";

const target = { accountId: "account-1122", channels: ["linkedin"] };
const post = {
  target,
  text: "1122 shares an evidence-backed AI education update.",
  idempotencyKey: "content:one",
};
const video = {
  target,
  videoUrl: "https://media.example/short.mp4",
  caption: "1122 explains the finding.",
  idempotencyKey: "content:video",
};

function provider(
  capabilities: Partial<SocialPublishingProvider["descriptor"]> = {},
): SocialPublishingProvider {
  return {
    descriptor: {
      id: "controlled",
      displayName: "Controlled provider",
      supportsScheduling: true,
      supportsDelete: true,
      supportsAnalytics: true,
      ...capabilities,
    },
    async publishPost(request) {
      return {
        providerId: "controlled",
        externalPostId: "post-1",
        publishedAt: "2026-08-16T08:00:00.000Z",
        idempotencyKey: request.idempotencyKey,
      };
    },
    async publishVideo(request) {
      return {
        providerId: "controlled",
        externalPostId: "video-1",
        url: "https://social.example/video-1",
        publishedAt: "2026-08-16T08:00:00.000Z",
        idempotencyKey: request.idempotencyKey,
      };
    },
    async schedulePost(request) {
      return {
        providerId: "controlled",
        externalScheduleId: "schedule-1",
        scheduledAt: request.scheduledAt,
        idempotencyKey: request.idempotencyKey,
      };
    },
    async deletePost(request) {
      return {
        providerId: "controlled",
        externalPostId: request.externalPostId,
        deletedAt: "2026-08-16T09:00:00.000Z",
      };
    },
    async getAnalytics(request) {
      return {
        providerId: "controlled",
        externalPostId: request.externalPostId,
        measuredAt: "2026-08-16T10:00:00.000Z",
        metrics: { impressions: 1122, clicks: 22 },
      };
    },
  };
}

function service(value = provider()): SocialPublishingService {
  const registry = new SocialProviderRegistry();
  registry.register(value);
  return new SocialPublishingService(registry);
}

describe("provider-independent social publishing", () => {
  it("publishes posts/videos, schedules, deletes, and retrieves analytics", async () => {
    const social = service();
    const signal = new AbortController().signal;
    await expect(
      social.publishPost({ providerId: "controlled", request: post }, signal),
    ).resolves.toMatchObject({ externalPostId: "post-1" });
    await expect(
      social.publishVideo({ providerId: "controlled", request: video }, signal),
    ).resolves.toMatchObject({ externalPostId: "video-1" });
    await expect(
      social.schedulePost(
        {
          providerId: "controlled",
          request: {
            kind: "post",
            scheduledAt: "2026-08-17T08:00:00.000Z",
            post,
            idempotencyKey: post.idempotencyKey,
          },
        },
        signal,
        new Date("2026-08-16T08:00:00.000Z"),
      ),
    ).resolves.toMatchObject({ externalScheduleId: "schedule-1" });
    await expect(
      social.deletePost(
        {
          providerId: "controlled",
          request: {
            target,
            externalPostId: "post-1",
            idempotencyKey: "delete:post-1",
          },
        },
        signal,
      ),
    ).resolves.toMatchObject({ externalPostId: "post-1" });
    await expect(
      social.getAnalytics(
        {
          providerId: "controlled",
          request: { target, externalPostId: "post-1" },
        },
        signal,
      ),
    ).resolves.toMatchObject({ metrics: { impressions: 1122 } });
  });

  it("rejects invalid input, unsupported capability, and bad provider output", async () => {
    const signal = new AbortController().signal;
    await expect(
      service().publishPost(
        { providerId: "controlled", request: { ...post, text: " " } },
        signal,
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_REQUEST_INVALID" });
    await expect(
      service(provider({ supportsScheduling: false })).schedulePost(
        {
          providerId: "controlled",
          request: {
            kind: "post",
            scheduledAt: "2026-08-17T08:00:00.000Z",
            post,
            idempotencyKey: post.idempotencyKey,
          },
        },
        signal,
        new Date("2026-08-16T08:00:00.000Z"),
      ),
    ).rejects.toMatchObject({ code: "SOCIAL_CAPABILITY_UNSUPPORTED" });
    const malformed = provider();
    malformed.publishPost = async () => ({
      providerId: "wrong",
      externalPostId: "post-1",
      publishedAt: "invalid",
      idempotencyKey: "content:one",
    });
    await expect(
      service(malformed).publishPost(
        { providerId: "controlled", request: post },
        signal,
      ),
    ).rejects.toBeInstanceOf(SocialPublishingError);
  });

  it("runs publications only through permission, approval, audit, and events", async () => {
    const registry = new ToolRegistry();
    for (const tool of createSocialPublishingTools(service()))
      registry.register(tool);
    const audits: ToolAuditRecord[] = [];
    const context = {
      workerId: "22222222-2222-4222-8222-222222222222",
      taskId: "33333333-3333-4333-8333-333333333333",
      runId: "44444444-4444-4444-8444-444444444444",
      approvalId: "55555555-5555-4555-8555-555555555555",
      signal: new AbortController().signal,
    };
    const denied = new ToolExecutor(
      registry,
      { authorize: async () => ({ allowed: true, code: "GRANTED" }) },
      { record: async (record) => void audits.push(record) },
      new InMemoryEventBus(),
    );
    await expect(
      denied.execute(
        "social.publish",
        { providerId: "controlled", kind: "post", post },
        context,
      ),
    ).rejects.toBeInstanceOf(ToolPermissionError);
    const approved = new ToolExecutor(
      registry,
      { authorize: async () => ({ allowed: true, code: "GRANTED" }) },
      { record: async (record) => void audits.push(record) },
      new InMemoryEventBus(),
      { authorize: async () => ({ allowed: true, code: "APPROVAL_CONSUMED" }) },
    );
    await expect(
      approved.execute(
        "social.publish",
        { providerId: "controlled", kind: "post", post },
        context,
      ),
    ).resolves.toMatchObject({ output: { externalPostId: "post-1" } });
    expect(audits.map(({ result }) => result)).toEqual(["denied", "success"]);
  });
});
