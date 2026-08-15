export type ConversationStatus = "active" | "archived";
export type ParticipantType = "operator" | "worker" | "system";
export type MessageRole = "user" | "assistant" | "system" | "tool";
export type ConversationToolCallStatus =
  | "started"
  | "completed"
  | "failed"
  | "cancelled";

export interface ConversationParticipant {
  readonly id: string;
  readonly type: ParticipantType;
  readonly participantId: string;
  readonly displayName: string;
  readonly joinedAt: Date;
  readonly leftAt?: Date;
}

export interface ConversationToolCall {
  readonly id: string;
  readonly messageId: string;
  readonly taskId?: string;
  readonly runId?: string;
  readonly toolName: string;
  readonly externalCallId: string;
  readonly status: ConversationToolCallStatus;
  readonly createdAt: Date;
  readonly finishedAt?: Date;
}

export interface ConversationAttachment {
  readonly id: string;
  readonly messageId: string;
  readonly workspaceFileId: string;
  readonly createdAt: Date;
}

export interface ConversationMessage {
  readonly id: string;
  readonly role: MessageRole;
  readonly content: string;
  readonly author: ConversationParticipant;
  readonly relatedTaskId?: string;
  readonly toolCalls: readonly ConversationToolCall[];
  readonly attachments: readonly ConversationAttachment[];
  readonly createdAt: Date;
}

export interface Conversation {
  readonly id: string;
  readonly workerId: string;
  readonly relatedTaskId?: string;
  readonly title?: string;
  readonly status: ConversationStatus;
  readonly participants: readonly ConversationParticipant[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly archivedAt?: Date;
}

export interface CreateConversationInput {
  readonly workerId: string;
  readonly workerName: string;
  readonly relatedTaskId?: string;
  readonly title?: string;
  readonly participants?: readonly {
    readonly type: Exclude<ParticipantType, "worker">;
    readonly participantId: string;
    readonly displayName: string;
  }[];
}

export interface AddMessageInput {
  readonly authorType: ParticipantType;
  readonly authorId: string;
  readonly role: MessageRole;
  readonly content: string;
  readonly relatedTaskId?: string;
}

export interface RecordConversationToolCallInput {
  readonly taskId?: string;
  readonly runId?: string;
  readonly toolName: string;
  readonly externalCallId: string;
  readonly status: ConversationToolCallStatus;
  readonly finishedAt?: Date;
}

export interface ConversationContext {
  readonly conversation: Conversation;
  readonly messages: readonly ConversationMessage[];
  readonly hasMore: boolean;
}
