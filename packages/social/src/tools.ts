import type { ToolResult, WorkerTool } from "@1122/tools";

import type {
  DeletePostRequest,
  GetAnalyticsRequest,
  SchedulePostRequest,
  SocialProviderSelection,
  SocialPublishToolInput,
} from "./contracts.js";
import { SocialPublishingError } from "./errors.js";
import type { SocialPublishingService } from "./service.js";

function selection<Request>(input: unknown): SocialProviderSelection<Request> {
  if (
    typeof input !== "object" ||
    input === null ||
    !("providerId" in input) ||
    typeof input.providerId !== "string" ||
    !("request" in input) ||
    typeof input.request !== "object" ||
    input.request === null
  )
    throw new SocialPublishingError(
      "SOCIAL_REQUEST_INVALID",
      "Social provider selection is invalid",
    );
  return input as unknown as SocialProviderSelection<Request>;
}

export function createSocialPublishingTools(
  service: SocialPublishingService,
): readonly WorkerTool[] {
  const publish: WorkerTool = {
    name: "social.publish",
    description:
      "Publish an approved post or video through a configured provider",
    permissions: ["social.publish"],
    async execute(input, context): Promise<ToolResult> {
      const value = input as SocialPublishToolInput;
      if (value?.kind === "post" && value.post && !value.video) {
        const receipt = await service.publishPost(
          { providerId: value.providerId, request: value.post },
          context.signal,
        );
        return {
          output: receipt,
          metadata: {
            providerId: receipt.providerId,
            externalPostId: receipt.externalPostId,
          },
        };
      }
      if (value?.kind === "video" && value.video && !value.post) {
        const receipt = await service.publishVideo(
          { providerId: value.providerId, request: value.video },
          context.signal,
        );
        return {
          output: receipt,
          metadata: {
            providerId: receipt.providerId,
            externalPostId: receipt.externalPostId,
          },
        };
      }
      throw new SocialPublishingError(
        "SOCIAL_REQUEST_INVALID",
        "Social publication input does not match its kind",
      );
    },
  };
  const schedule: WorkerTool = {
    name: "social.schedule",
    description:
      "Schedule approved social content through a configured provider",
    permissions: ["social.publish"],
    async execute(input, context): Promise<ToolResult> {
      const value = selection<SchedulePostRequest>(input);
      const receipt = await service.schedulePost(value, context.signal);
      return { output: receipt, metadata: { providerId: receipt.providerId } };
    },
  };
  const remove: WorkerTool = {
    name: "social.delete",
    description: "Delete approved externally published social content",
    permissions: ["social.publish"],
    async execute(input, context): Promise<ToolResult> {
      const value = selection<DeletePostRequest>(input);
      const receipt = await service.deletePost(value, context.signal);
      return { output: receipt, metadata: { providerId: receipt.providerId } };
    },
  };
  const analytics: WorkerTool = {
    name: "social.analytics",
    description: "Retrieve analytics for a published social resource",
    permissions: ["social.read"],
    async execute(input, context): Promise<ToolResult> {
      const value = selection<GetAnalyticsRequest>(input);
      const result = await service.getAnalytics(value, context.signal);
      return { output: result, metadata: { providerId: result.providerId } };
    },
  };
  return Object.freeze([publish, schedule, remove, analytics]);
}
