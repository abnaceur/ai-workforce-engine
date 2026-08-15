import { randomUUID } from "node:crypto";
import {
  RuleBasedChatIntentRouter,
  WorkerChatService,
  normalizeChatInput,
  type ChatConversationPort,
} from "@1122/chat";
import type {
  Conversation,
  ConversationAttachment,
  ConversationContext,
  ConversationMessage,
} from "@1122/conversations";
import type { Task } from "@1122/task-protocol";
import type { Worker } from "@1122/worker-protocol";
import { describe, expect, it } from "vitest";

const now = new Date("2026-08-16T00:00:00Z");
const workerId = randomUUID();
const worker: Worker = Object.freeze({
  id: workerId,
  slug: "mounir",
  name: "Mounir",
  role: "Digital Marketing Agent",
  domainId: randomUUID(),
  runtimeProfileId: "codex-default",
  status: "ready",
  createdAt: now,
  updatedAt: now,
});

class FakeConversations implements ChatConversationPort {
  conversation?: Conversation;
  messages: ConversationMessage[] = [];
  requested?: string;
  async create(
    input: Parameters<ChatConversationPort["create"]>[0],
  ): Promise<Conversation> {
    const conversation: Conversation = Object.freeze({
      id: randomUUID(),
      workerId: input.workerId,
      title: input.title,
      status: "active",
      participants: Object.freeze([
        {
          id: randomUUID(),
          type: "worker" as const,
          participantId: input.workerId,
          displayName: input.workerName,
          joinedAt: now,
        },
        {
          id: randomUUID(),
          type: "operator" as const,
          participantId: input.participants?.[0]?.participantId ?? "operator",
          displayName: input.participants?.[0]?.displayName ?? "Operator",
          joinedAt: now,
        },
      ]),
      createdAt: now,
      updatedAt: now,
    });
    this.conversation = conversation;
    return conversation;
  }
  async addMessage(
    _workerId: string,
    _conversationId: string,
    input: Parameters<ChatConversationPort["addMessage"]>[2],
  ): Promise<ConversationMessage> {
    const author = this.conversation?.participants.find(
      ({ participantId }) => participantId === input.authorId,
    );
    if (!author) throw new Error("missing author");
    const message = Object.freeze({
      id: randomUUID(),
      role: input.role,
      content: input.content,
      author,
      toolCalls: Object.freeze([]),
      attachments: Object.freeze([]),
      createdAt: now,
    });
    this.messages.push(message);
    return message;
  }
  async attach(
    _workerId: string,
    _conversationId: string,
    messageId: string,
    workspaceFileId: string,
  ): Promise<ConversationAttachment> {
    const attachment = Object.freeze({
      id: randomUUID(),
      messageId,
      workspaceFileId,
      createdAt: now,
    });
    this.messages = this.messages.map((message) =>
      message.id === messageId
        ? Object.freeze({
            ...message,
            attachments: Object.freeze([...message.attachments, attachment]),
          })
        : message,
    );
    return attachment;
  }
  async context(): Promise<ConversationContext> {
    if (!this.conversation) throw new Error("missing conversation");
    return Object.freeze({
      conversation: this.conversation,
      messages: Object.freeze([...this.messages]),
      hasMore: false,
    });
  }
  async requestResponse(
    _workerId: string,
    _conversationId: string,
    messageId: string,
  ): Promise<void> {
    this.requested = messageId;
  }
  async relateTask(
    _workerId: string,
    _conversationId: string,
    messageId: string,
    taskId: string,
  ): Promise<void> {
    this.messages = this.messages.map((message) =>
      message.id === messageId
        ? Object.freeze({ ...message, relatedTaskId: taskId })
        : message,
    );
  }
}

describe("worker chat", () => {
  it("routes explicit work into a canonical task with attachment traceability", async () => {
    const conversations = new FakeConversations();
    const tasks: Task[] = [];
    const service = new WorkerChatService(
      { get: async () => worker },
      conversations,
      {
        create: async (input) => {
          const task = Object.freeze({
            ...input,
            id: randomUUID(),
            priority: input.priority ?? 50,
            status: "queued" as const,
            createdAt: now,
            updatedAt: now,
          });
          tasks.push(task);
          return task;
        },
      },
      new RuleBasedChatIntentRouter(),
    );
    const fileId = randomUUID();
    const result = await service.send(workerId, {
      operatorId: "op-1",
      operatorName: "Operator",
      content: "Prepare tomorrow's 1122 marketing campaign.",
      attachmentIds: [fileId, fileId],
    });
    expect(result.outcome).toBe("task");
    expect(tasks[0]).toMatchObject({
      workerId,
      objective: "Prepare tomorrow's 1122 marketing campaign.",
      input: { source: "operator_chat", attachmentIds: [fileId] },
    });
    expect(result.message.attachments).toEqual([
      expect.objectContaining({ workspaceFileId: fileId }),
    ]);
    expect(result.message.relatedTaskId).toBe(tasks[0]?.id);
    expect(conversations.requested).toBeUndefined();
  });

  it("requests a runtime conversation response for non-actionable turns", async () => {
    const conversations = new FakeConversations();
    const service = new WorkerChatService(
      { get: async () => worker },
      conversations,
      {
        create: async () => {
          throw new Error("task should not be created");
        },
      },
      new RuleBasedChatIntentRouter(),
    );
    const result = await service.send(workerId, {
      operatorId: "op-1",
      operatorName: "Operator",
      content: "How are you today?",
    });
    expect(result).toMatchObject({
      outcome: "conversation_response",
      responseStatus: "requested",
    });
    expect(conversations.requested).toBe(result.message.id);
  });

  it("classifies conservatively and rejects invalid bounded input", () => {
    const router = new RuleBasedChatIntentRouter();
    expect(
      router.classify("Could you research current AI education topics? "),
    ).toBe("task");
    expect(router.classify("What did you find yesterday?")).toBe(
      "conversation_response",
    );
    expect(() =>
      normalizeChatInput({
        operatorId: "op",
        operatorName: "Operator",
        content: " ",
        attachmentIds: [],
      }),
    ).toThrowError(/content/i);
    expect(() =>
      normalizeChatInput({
        operatorId: "op",
        operatorName: "Operator",
        content: "hello",
        attachmentIds: Array.from({ length: 21 }, randomUUID),
      }),
    ).toThrowError(/20/);
  });
});
