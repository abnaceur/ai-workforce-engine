import { createDomainEvent, type AnyDomainEvent } from "@1122/events";
import type { DataSource, EntityManager } from "typeorm";

import type {
  AddMessageInput,
  Conversation,
  ConversationAttachment,
  ConversationContext,
  ConversationMessage,
  ConversationParticipant,
  ConversationToolCall,
  CreateConversationInput,
  MessageRole,
  ParticipantType,
  RecordConversationToolCallInput,
} from "./contracts.js";
import {
  ConversationNotFoundError,
  ConversationReferenceError,
} from "./errors.js";
import {
  normalizeConversation,
  normalizeMessage,
  normalizeToolCall,
  UUID,
  validateContextRequest,
} from "./validation.js";

interface ConversationRow {
  id: string;
  worker_id: string;
  related_task_id: string | null;
  title: string | null;
  status: "active" | "archived";
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
}
interface ParticipantRow {
  id: string;
  type: ParticipantType;
  participant_id: string;
  display_name: string;
  joined_at: Date;
  left_at: Date | null;
}
interface MessageRow {
  id: string;
  author_participant_id: string;
  role: MessageRole;
  content: string;
  related_task_id: string | null;
  created_at: Date;
}
interface ToolCallRow {
  id: string;
  message_id: string;
  task_id: string | null;
  run_id: string | null;
  tool_name: string;
  external_call_id: string;
  status: ConversationToolCall["status"];
  created_at: Date;
  finished_at: Date | null;
}
interface AttachmentRow {
  id: string;
  message_id: string;
  workspace_file_id: string;
  created_at: Date;
}

export interface ConversationMutation<T> {
  readonly value: T;
  readonly event: AnyDomainEvent;
}

const CONVERSATION_COLUMNS =
  "id, worker_id, related_task_id, title, status, created_at, updated_at, archived_at";

function participant(row: ParticipantRow): ConversationParticipant {
  return Object.freeze({
    id: row.id,
    type: row.type,
    participantId: row.participant_id,
    displayName: row.display_name,
    joinedAt: row.joined_at,
    ...(row.left_at ? { leftAt: row.left_at } : {}),
  });
}
function conversation(
  row: ConversationRow,
  people: readonly ParticipantRow[],
): Conversation {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    ...(row.related_task_id ? { relatedTaskId: row.related_task_id } : {}),
    ...(row.title ? { title: row.title } : {}),
    status: row.status,
    participants: Object.freeze(people.map(participant)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.archived_at ? { archivedAt: row.archived_at } : {}),
  });
}
function toolCall(row: ToolCallRow): ConversationToolCall {
  return Object.freeze({
    id: row.id,
    messageId: row.message_id,
    ...(row.task_id ? { taskId: row.task_id } : {}),
    ...(row.run_id ? { runId: row.run_id } : {}),
    toolName: row.tool_name,
    externalCallId: row.external_call_id,
    status: row.status,
    createdAt: row.created_at,
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
  });
}
function attachment(row: AttachmentRow): ConversationAttachment {
  return Object.freeze({
    id: row.id,
    messageId: row.message_id,
    workspaceFileId: row.workspace_file_id,
    createdAt: row.created_at,
  });
}

async function event(
  manager: EntityManager,
  value: Conversation,
  type: "conversation.created" | "conversation.message.created",
  message?: MessageRow,
): Promise<AnyDomainEvent> {
  const taskId = message?.related_task_id ?? value.relatedTaskId;
  const data =
    type === "conversation.created"
      ? {
          conversationId: value.id,
          workerId: value.workerId,
          ...(taskId ? { taskId } : {}),
        }
      : {
          conversationId: value.id,
          workerId: value.workerId,
          ...(message?.related_task_id
            ? { taskId: message.related_task_id }
            : {}),
          messageId: message?.id ?? "",
          role: message?.role ?? "system",
        };
  const saved = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb) RETURNING id, sequence, occurred_at`,
    [
      value.workerId,
      "taskId" in data ? data.taskId : null,
      type,
      JSON.stringify({ schemaVersion: 1, ...data }),
    ],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = saved[0];
  if (!row) throw new Error("Conversation event insert returned no data");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "conversation", id: value.id },
    correlation: { workerId: value.workerId, ...(taskId ? { taskId } : {}) },
    data,
  } as Parameters<typeof createDomainEvent>[0]) as AnyDomainEvent;
}

export class PostgresConversationRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(
    input: CreateConversationInput,
  ): Promise<ConversationMutation<Conversation>> {
    const value = normalizeConversation(input);
    try {
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          const workers = (await manager.query(
            "SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL FOR SHARE",
            [value.workerId],
          )) as Array<{ id: string }>;
          if (!workers[0]) throw new ConversationReferenceError();
          const rows = (await manager.query(
            `INSERT INTO conversations (worker_id, related_task_id, title)
           VALUES ($1, $2, $3) RETURNING ${CONVERSATION_COLUMNS}`,
            [value.workerId, value.relatedTaskId ?? null, value.title ?? null],
          )) as ConversationRow[];
          const row = rows[0];
          if (!row) throw new Error("Conversation insert returned no data");
          const inputs = [
            {
              type: "worker" as const,
              participantId: value.workerId,
              displayName: value.workerName,
            },
            ...value.participants,
          ];
          const people: ParticipantRow[] = [];
          for (const person of inputs) {
            const inserted = (await manager.query(
              `INSERT INTO conversation_participants (conversation_id, type, participant_id, display_name)
             VALUES ($1, $2, $3, $4)
             RETURNING id, type, participant_id, display_name, joined_at, left_at`,
              [row.id, person.type, person.participantId, person.displayName],
            )) as ParticipantRow[];
            if (!inserted[0])
              throw new Error("Participant insert returned no data");
            people.push(inserted[0]);
          }
          const result = conversation(row, people);
          return Object.freeze({
            value: result,
            event: await event(manager, result, "conversation.created"),
          });
        },
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "23503"
      )
        throw new ConversationReferenceError();
      throw error;
    }
  }

  async addMessage(
    workerId: string,
    conversationId: string,
    input: AddMessageInput,
  ): Promise<ConversationMutation<ConversationMessage>> {
    validateContextRequest(workerId, conversationId, 1);
    const value = normalizeMessage(input);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const loaded = await this.loadConversation(
        manager,
        workerId,
        conversationId,
        true,
      );
      if (loaded.value.status !== "active")
        throw new ConversationNotFoundError();
      const author = loaded.people.find(
        ({ type, participant_id }) =>
          type === value.authorType && participant_id === value.authorId,
      );
      if (!author || author.left_at) throw new ConversationReferenceError();
      const rows = (await manager.query(
        `INSERT INTO conversation_messages (conversation_id, worker_id, author_participant_id, role, content, related_task_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, author_participant_id, role, content, related_task_id, created_at`,
        [
          conversationId,
          workerId,
          author.id,
          value.role,
          value.content,
          value.relatedTaskId ?? loaded.value.relatedTaskId ?? null,
        ],
      )) as MessageRow[];
      const row = rows[0];
      if (!row) throw new Error("Message insert returned no data");
      await manager.query(
        "UPDATE conversations SET updated_at = now() WHERE id = $1",
        [conversationId],
      );
      const message = this.message(row, author, [], []);
      return Object.freeze({
        value: message,
        event: await event(
          manager,
          loaded.value,
          "conversation.message.created",
          row,
        ),
      });
    });
  }

  async recordToolCall(
    workerId: string,
    conversationId: string,
    messageId: string,
    input: RecordConversationToolCallInput,
  ): Promise<ConversationToolCall> {
    validateContextRequest(workerId, conversationId, 1);
    if (!UUID.test(messageId)) throw new ConversationReferenceError();
    const value = normalizeToolCall(input);
    try {
      const rows = (await this.dataSource.query(
        `INSERT INTO conversation_tool_calls (conversation_id, worker_id, message_id, task_id, run_id, tool_name, external_call_id, status, finished_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id, message_id, task_id, run_id, tool_name, external_call_id, status, created_at, finished_at`,
        [
          conversationId,
          workerId,
          messageId,
          value.taskId ?? null,
          value.runId ?? null,
          value.toolName,
          value.externalCallId,
          value.status,
          value.finishedAt ?? null,
        ],
      )) as ToolCallRow[];
      if (!rows[0]) throw new Error("Tool call insert returned no data");
      return toolCall(rows[0]);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "23503"
      )
        throw new ConversationReferenceError();
      throw error;
    }
  }

  async attach(
    workerId: string,
    conversationId: string,
    messageId: string,
    workspaceFileId: string,
  ): Promise<ConversationAttachment> {
    validateContextRequest(workerId, conversationId, 1);
    if (!UUID.test(messageId) || !UUID.test(workspaceFileId))
      throw new ConversationReferenceError();
    try {
      const rows = (await this.dataSource.query(
        `INSERT INTO conversation_attachments (conversation_id, worker_id, message_id, workspace_file_id)
         VALUES ($1,$2,$3,$4) RETURNING id, message_id, workspace_file_id, created_at`,
        [conversationId, workerId, messageId, workspaceFileId],
      )) as AttachmentRow[];
      if (!rows[0]) throw new Error("Attachment insert returned no data");
      return attachment(rows[0]);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "23503"
      )
        throw new ConversationReferenceError();
      throw error;
    }
  }

  async requestResponse(
    workerId: string,
    conversationId: string,
    messageId: string,
  ): Promise<AnyDomainEvent> {
    validateContextRequest(workerId, conversationId, 1);
    if (!UUID.test(messageId)) throw new ConversationReferenceError();
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const loaded = await this.loadConversation(
        manager,
        workerId,
        conversationId,
        true,
      );
      const messages = (await manager.query(
        `SELECT id FROM conversation_messages
         WHERE id = $1 AND conversation_id = $2 AND worker_id = $3 AND role = 'user'`,
        [messageId, conversationId, workerId],
      )) as Array<{ id: string }>;
      if (!messages[0]) throw new ConversationReferenceError();
      const rows = (await manager.query(
        `INSERT INTO worker_events (worker_id, type, payload)
         VALUES ($1, 'conversation.response.requested', $2::jsonb)
         RETURNING id, sequence, occurred_at`,
        [
          workerId,
          JSON.stringify({
            schemaVersion: 1,
            conversationId,
            workerId,
            messageId,
          }),
        ],
      )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
      const row = rows[0];
      if (!row)
        throw new Error("Conversation response event insert returned no data");
      return createDomainEvent({
        id: row.id,
        sequence: row.sequence,
        type: "conversation.response.requested",
        occurredAt: row.occurred_at,
        subject: { kind: "conversation", id: loaded.value.id },
        correlation: { workerId },
        data: { conversationId, workerId, messageId },
      });
    });
  }

  async relateTask(
    workerId: string,
    conversationId: string,
    messageId: string,
    taskId: string,
  ): Promise<void> {
    validateContextRequest(workerId, conversationId, 1);
    if (!UUID.test(messageId) || !UUID.test(taskId))
      throw new ConversationReferenceError();
    try {
      const rows = (await this.dataSource.query(
        `UPDATE conversation_messages SET related_task_id = $4
         WHERE id = $1 AND conversation_id = $2 AND worker_id = $3 AND role = 'user'
         RETURNING id`,
        [messageId, conversationId, workerId, taskId],
      )) as Array<{ id: string }>;
      if (!rows[0]) throw new ConversationReferenceError();
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "23503"
      )
        throw new ConversationReferenceError();
      throw error;
    }
  }

  async context(
    workerId: string,
    conversationId: string,
    limit = 50,
  ): Promise<ConversationContext> {
    validateContextRequest(workerId, conversationId, limit);
    const loaded = await this.loadConversation(
      this.dataSource,
      workerId,
      conversationId,
    );
    const descending = (await this.dataSource.query(
      `SELECT id, author_participant_id, role, content, related_task_id, created_at
       FROM conversation_messages WHERE conversation_id = $1
       ORDER BY created_at DESC, id DESC LIMIT $2`,
      [conversationId, limit + 1],
    )) as MessageRow[];
    const hasMore = descending.length > limit;
    const messageRows = descending.slice(0, limit).reverse();
    const ids = messageRows.map(({ id }) => id);
    const calls =
      ids.length === 0
        ? []
        : ((await this.dataSource.query(
            `SELECT id, message_id, task_id, run_id, tool_name, external_call_id, status, created_at, finished_at
       FROM conversation_tool_calls WHERE message_id = ANY($1::uuid[]) ORDER BY created_at, id`,
            [ids],
          )) as ToolCallRow[]);
    const files =
      ids.length === 0
        ? []
        : ((await this.dataSource.query(
            `SELECT id, message_id, workspace_file_id, created_at FROM conversation_attachments
       WHERE message_id = ANY($1::uuid[]) ORDER BY created_at, id`,
            [ids],
          )) as AttachmentRow[]);
    return Object.freeze({
      conversation: loaded.value,
      messages: Object.freeze(
        messageRows.map((row) =>
          this.message(
            row,
            loaded.people.find(({ id }) => id === row.author_participant_id) ??
              (() => {
                throw new ConversationReferenceError();
              })(),
            calls.filter(({ message_id }) => message_id === row.id),
            files.filter(({ message_id }) => message_id === row.id),
          ),
        ),
      ),
      hasMore,
    });
  }

  private message(
    row: MessageRow,
    author: ParticipantRow,
    calls: readonly ToolCallRow[],
    files: readonly AttachmentRow[],
  ): ConversationMessage {
    return Object.freeze({
      id: row.id,
      role: row.role,
      content: row.content,
      author: participant(author),
      ...(row.related_task_id ? { relatedTaskId: row.related_task_id } : {}),
      toolCalls: Object.freeze(calls.map(toolCall)),
      attachments: Object.freeze(files.map(attachment)),
      createdAt: row.created_at,
    });
  }

  private async loadConversation(
    source: DataSource | EntityManager,
    workerId: string,
    conversationId: string,
    lock = false,
  ): Promise<{ value: Conversation; people: ParticipantRow[] }> {
    const rows = (await source.query(
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations WHERE id = $1 AND worker_id = $2${lock ? " FOR UPDATE" : ""}`,
      [conversationId, workerId],
    )) as ConversationRow[];
    if (!rows[0]) throw new ConversationNotFoundError();
    const people = (await source.query(
      "SELECT id, type, participant_id, display_name, joined_at, left_at FROM conversation_participants WHERE conversation_id = $1 ORDER BY joined_at, id",
      [conversationId],
    )) as ParticipantRow[];
    return { value: conversation(rows[0], people), people };
  }
}
