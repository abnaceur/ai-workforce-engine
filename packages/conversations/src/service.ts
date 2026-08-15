import type { EventBus } from "@1122/events";
import type {
  AddMessageInput,
  Conversation,
  ConversationAttachment,
  ConversationContext,
  ConversationMessage,
  CreateConversationInput,
} from "./contracts.js";
import type {
  ConversationMutation,
  PostgresConversationRepository,
} from "./repository.js";

export class ConversationService {
  constructor(
    private readonly repository: PostgresConversationRepository,
    private readonly events: EventBus,
  ) {}
  async create(input: CreateConversationInput): Promise<Conversation> {
    return this.publish(await this.repository.create(input));
  }
  async addMessage(
    workerId: string,
    conversationId: string,
    input: AddMessageInput,
  ): Promise<ConversationMessage> {
    return this.publish(
      await this.repository.addMessage(workerId, conversationId, input),
    );
  }
  attach(
    workerId: string,
    conversationId: string,
    messageId: string,
    workspaceFileId: string,
  ): Promise<ConversationAttachment> {
    return this.repository.attach(
      workerId,
      conversationId,
      messageId,
      workspaceFileId,
    );
  }
  context(
    workerId: string,
    conversationId: string,
    limit?: number,
  ): Promise<ConversationContext> {
    return this.repository.context(workerId, conversationId, limit);
  }
  async requestResponse(
    workerId: string,
    conversationId: string,
    messageId: string,
  ): Promise<void> {
    await this.events.publish(
      await this.repository.requestResponse(
        workerId,
        conversationId,
        messageId,
      ),
    );
  }
  relateTask(
    workerId: string,
    conversationId: string,
    messageId: string,
    taskId: string,
  ): Promise<void> {
    return this.repository.relateTask(
      workerId,
      conversationId,
      messageId,
      taskId,
    );
  }
  private async publish<T>(result: ConversationMutation<T>): Promise<T> {
    await this.events.publish(result.event);
    return result.value;
  }
}
