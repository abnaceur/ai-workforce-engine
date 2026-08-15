import {
  ConversationValidationError,
  normalizeConversation,
  normalizeMessage,
  normalizeToolCall,
} from "@1122/conversations";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe("conversation validation", () => {
  it("normalizes participants and bounded message/tool references", () => {
    const workerId = randomUUID();
    expect(normalizeConversation({
      workerId,
      workerName: " Mounir ",
      title: " Campaign chat ",
      participants: [{ type: "operator", participantId: " op-1 ", displayName: " Operator " }],
    })).toMatchObject({ workerName: "Mounir", title: "Campaign chat" });
    expect(normalizeMessage({ authorType: "operator", authorId: " op-1 ", role: "user", content: " Continue the task " })).toMatchObject({ authorId: "op-1", content: "Continue the task" });
    expect(normalizeToolCall({ toolName: "browser.navigate", externalCallId: " call-1 ", status: "started" })).toMatchObject({ externalCallId: "call-1" });
    expect(normalizeToolCall({ toolName: "browser.navigate", externalCallId: " call-2 ", status: "completed", finishedAt: new Date() })).toMatchObject({ externalCallId: "call-2" });
  });

  it("rejects duplicate participants and invalid or empty content", () => {
    expect(() => normalizeConversation({
      workerId: randomUUID(),
      workerName: "Worker",
      participants: [
        { type: "operator", participantId: "same", displayName: "One" },
        { type: "operator", participantId: "same", displayName: "Two" },
      ],
    })).toThrowError(ConversationValidationError);
    expect(() => normalizeMessage({ authorType: "operator", authorId: "op", role: "user", content: " " })).toThrowError(ConversationValidationError);
    expect(() => normalizeToolCall({ runId: randomUUID(), toolName: "browser.navigate", externalCallId: "call", status: "started" })).toThrowError(ConversationValidationError);
    expect(() => normalizeToolCall({ toolName: "browser.navigate", externalCallId: "call", status: "completed" })).toThrowError(ConversationValidationError);
    expect(() => normalizeConversation({ workerId: randomUUID(), workerName: "Worker", participants: [{ type: "worker", participantId: "other", displayName: "Other" }] } as never)).toThrowError(ConversationValidationError);
    expect(() => normalizeMessage({ authorType: "unknown", authorId: "op", role: "user", content: "hello" } as never)).toThrowError(ConversationValidationError);
  });
});
