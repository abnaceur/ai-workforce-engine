import type { EventBus } from "@1122/events";
import type { AddMessageInput, Conversation, ConversationMessage, CreateConversationInput } from "./contracts.js";
import type { ConversationMutation, PostgresConversationRepository } from "./repository.js";

export class ConversationService {
  constructor(private readonly repository: PostgresConversationRepository, private readonly events: EventBus) {}
  async create(input: CreateConversationInput): Promise<Conversation> { return this.publish(await this.repository.create(input)); }
  async addMessage(workerId: string, conversationId: string, input: AddMessageInput): Promise<ConversationMessage> { return this.publish(await this.repository.addMessage(workerId, conversationId, input)); }
  private async publish<T>(result: ConversationMutation<T>): Promise<T> { await this.events.publish(result.event); return result.value; }
}
