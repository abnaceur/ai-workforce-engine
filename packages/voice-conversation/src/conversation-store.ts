import type { AddMessageInput, ConversationMessage } from "@1122/conversations";
import type { VoiceConversationStore } from "./contracts.js";

export interface PersistentConversationPort {
  addMessage(
    workerId: string,
    conversationId: string,
    input: AddMessageInput,
  ): Promise<ConversationMessage>;
}

export class ConversationServiceVoiceStore implements VoiceConversationStore {
  constructor(private readonly conversations: PersistentConversationPort) {}

  async recordUserTranscript(input: {
    workerId: string;
    conversationId: string;
    operatorId: string;
    content: string;
    transcriptionId: string;
  }): Promise<{ messageId: string }> {
    const message = await this.conversations.addMessage(
      input.workerId,
      input.conversationId,
      {
        authorType: "operator",
        authorId: input.operatorId,
        role: "user",
        content: input.content,
      },
    );
    return Object.freeze({ messageId: message.id });
  }

  async recordWorkerResponse(input: {
    workerId: string;
    conversationId: string;
    content: string;
    runId: string;
  }): Promise<{ messageId: string }> {
    const message = await this.conversations.addMessage(
      input.workerId,
      input.conversationId,
      {
        authorType: "worker",
        authorId: input.workerId,
        role: "assistant",
        content: input.content,
      },
    );
    return Object.freeze({ messageId: message.id });
  }
}
