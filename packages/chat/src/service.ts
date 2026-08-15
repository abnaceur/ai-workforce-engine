import type {
  Conversation,
  ConversationAttachment,
  ConversationContext,
  ConversationMessage,
  CreateConversationInput,
} from "@1122/conversations";
import type { CreateTaskInput, Task } from "@1122/task-protocol";
import type { Worker } from "@1122/worker-protocol";
import type { ChatIntentRouter } from "./intent.js";
import {
  normalizeChatInput,
  type SendWorkerMessageInput,
} from "./validation.js";

export interface ChatConversationPort {
  create(input: CreateConversationInput): Promise<Conversation>;
  addMessage(
    workerId: string,
    conversationId: string,
    input: {
      authorType: "operator";
      authorId: string;
      role: "user";
      content: string;
    },
  ): Promise<ConversationMessage>;
  attach(
    workerId: string,
    conversationId: string,
    messageId: string,
    workspaceFileId: string,
  ): Promise<ConversationAttachment>;
  context(
    workerId: string,
    conversationId: string,
    limit?: number,
  ): Promise<ConversationContext>;
  requestResponse(
    workerId: string,
    conversationId: string,
    messageId: string,
  ): Promise<void>;
  relateTask(
    workerId: string,
    conversationId: string,
    messageId: string,
    taskId: string,
  ): Promise<void>;
}

export interface ChatWorkerPort {
  get(id: string): Promise<Worker>;
}
export interface ChatTaskPort {
  create(input: CreateTaskInput): Promise<Task>;
}

export type WorkerChatResult =
  | Readonly<{
      outcome: "conversation_response";
      responseStatus: "requested";
      conversation: Conversation;
      message: ConversationMessage;
    }>
  | Readonly<{
      outcome: "task";
      conversation: Conversation;
      message: ConversationMessage;
      task: Task;
    }>;

function taskTitle(content: string): string {
  const firstLine = content.split(/\r?\n/, 1)[0]?.trim() ?? content;
  return firstLine.length <= 120
    ? firstLine
    : `${firstLine.slice(0, 117).trimEnd()}…`;
}

export class WorkerChatService {
  constructor(
    private readonly workers: ChatWorkerPort,
    private readonly conversations: ChatConversationPort,
    private readonly tasks: ChatTaskPort,
    private readonly intents: ChatIntentRouter,
  ) {}

  async send(
    workerId: string,
    raw: SendWorkerMessageInput,
  ): Promise<WorkerChatResult> {
    const input = normalizeChatInput(raw);
    const worker = await this.workers.get(workerId);
    const conversation = input.conversationId
      ? (await this.conversations.context(workerId, input.conversationId, 1))
          .conversation
      : await this.conversations.create({
          workerId,
          workerName: worker.name,
          title: taskTitle(input.content),
          participants: [
            {
              type: "operator",
              participantId: input.operatorId,
              displayName: input.operatorName,
            },
          ],
        });
    const created = await this.conversations.addMessage(
      workerId,
      conversation.id,
      {
        authorType: "operator",
        authorId: input.operatorId,
        role: "user",
        content: input.content,
      },
    );
    for (const attachmentId of input.attachmentIds)
      await this.conversations.attach(
        workerId,
        conversation.id,
        created.id,
        attachmentId,
      );
    if (this.intents.classify(input.content) === "task") {
      const task = await this.tasks.create({
        workerId,
        title: taskTitle(input.content),
        objective: input.content,
        input: {
          source: "operator_chat",
          conversationId: conversation.id,
          messageId: created.id,
          attachmentIds: [...input.attachmentIds],
        },
        priority: input.priority,
        idempotencyKey: `chat-message:${created.id}`,
      });
      await this.conversations.relateTask(
        workerId,
        conversation.id,
        created.id,
        task.id,
      );
      const context = await this.conversations.context(
        workerId,
        conversation.id,
        1,
      );
      const message = context.messages.at(-1) ?? created;
      return Object.freeze({
        outcome: "task",
        conversation: context.conversation,
        message,
        task,
      });
    }

    const context = await this.conversations.context(
      workerId,
      conversation.id,
      1,
    );
    const message = context.messages.at(-1) ?? created;
    await this.conversations.requestResponse(
      workerId,
      conversation.id,
      message.id,
    );
    return Object.freeze({
      outcome: "conversation_response",
      responseStatus: "requested",
      conversation: context.conversation,
      message,
    });
  }
}
