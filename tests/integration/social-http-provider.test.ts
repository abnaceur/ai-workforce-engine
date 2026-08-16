import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  HttpSocialPublishingProvider,
  SocialProviderRegistry,
  SocialPublishingService,
} from "@1122/social";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("HTTP social provider contract", () => {
  let server: Server | undefined;
  let baseUrl = "";
  const requests: Array<{ path: string; authorized: boolean }> = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const value = JSON.parse(body) as Record<string, unknown>;
        const path = request.url ?? "";
        requests.push({
          path,
          authorized:
            request.headers.authorization ===
            "Bearer provider-secret-token-1122",
        });
        const common = { providerId: "gateway" };
        const output = path.endsWith("publish-post")
          ? {
              ...common,
              externalPostId: "post-http",
              publishedAt: "2026-08-16T08:00:00.000Z",
              idempotencyKey: value.idempotencyKey,
            }
          : path.endsWith("publish-video")
            ? {
                ...common,
                externalPostId: "video-http",
                publishedAt: "2026-08-16T08:00:00.000Z",
                idempotencyKey: value.idempotencyKey,
              }
            : path.endsWith("schedule-post")
              ? {
                  ...common,
                  externalScheduleId: "schedule-http",
                  scheduledAt: value.scheduledAt,
                  idempotencyKey: value.idempotencyKey,
                }
              : path.endsWith("delete-post")
                ? {
                    ...common,
                    externalPostId: value.externalPostId,
                    deletedAt: "2026-08-16T09:00:00.000Z",
                  }
                : {
                    ...common,
                    externalPostId: value.externalPostId,
                    measuredAt: "2026-08-16T10:00:00.000Z",
                    metrics: { impressions: 1122 },
                  };
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(output));
      });
    });
    await new Promise<void>((resolve, reject) => {
      server?.once("error", reject);
      server?.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server?.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it("executes every adapter operation while keeping credentials internal", async () => {
    const registry = new SocialProviderRegistry();
    registry.register(
      new HttpSocialPublishingProvider({
        descriptor: {
          id: "gateway",
          displayName: "Controlled HTTP gateway",
          supportsScheduling: true,
          supportsDelete: true,
          supportsAnalytics: true,
        },
        baseUrl,
        bearerToken: "provider-secret-token-1122",
        allowInsecureLocalhost: true,
      }),
    );
    const service = new SocialPublishingService(registry);
    const signal = new AbortController().signal;
    const target = { accountId: "account-1122" };
    const post = {
      target,
      text: "1122 evidence-backed update",
      idempotencyKey: "http:post",
    };
    const video = {
      target,
      videoUrl: "https://media.example/video.mp4",
      caption: "1122 video",
      idempotencyKey: "http:video",
    };
    await service.publishPost({ providerId: "gateway", request: post }, signal);
    await service.publishVideo(
      { providerId: "gateway", request: video },
      signal,
    );
    await service.schedulePost(
      {
        providerId: "gateway",
        request: {
          kind: "post",
          post,
          scheduledAt: "2026-08-17T08:00:00.000Z",
          idempotencyKey: post.idempotencyKey,
        },
      },
      signal,
      new Date("2026-08-16T08:00:00.000Z"),
    );
    await service.deletePost(
      {
        providerId: "gateway",
        request: {
          target,
          externalPostId: "post-http",
          idempotencyKey: "http:delete",
        },
      },
      signal,
    );
    await service.getAnalytics(
      {
        providerId: "gateway",
        request: { target, externalPostId: "post-http" },
      },
      signal,
    );
    expect(requests.map(({ path }) => path)).toEqual([
      "/v1/publish-post",
      "/v1/publish-video",
      "/v1/schedule-post",
      "/v1/delete-post",
      "/v1/analytics",
    ]);
    expect(requests.every(({ authorized }) => authorized)).toBe(true);
    expect(JSON.stringify(requests)).not.toContain(
      "provider-secret-token-1122",
    );
  });
});
