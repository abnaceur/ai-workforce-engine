import type {
  AddMessageInput,
  CreateConversationInput,
  RecordConversationToolCallInput,
} from "./contracts.js";
import { ConversationValidationError } from "./errors.js";

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOOL = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const CREATE_PARTICIPANT_TYPES = new Set(["operator", "system"]);
const PARTICIPANT_TYPES = new Set(["operator", "worker", "system"]);
const MESSAGE_ROLES = new Set(["user", "assistant", "system", "tool"]);
const TOOL_CALL_STATUSES = new Set(["started", "completed", "failed", "cancelled"]);

function identity(value: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum)
    throw new ConversationValidationError();
  return normalized;
}

export function normalizeConversation(input: CreateConversationInput) {
  if (!UUID.test(input.workerId) || (input.relatedTaskId && !UUID.test(input.relatedTaskId)))
    throw new ConversationValidationError();
  const title = input.title?.trim();
  if (title !== undefined && (!title || title.length > 500))
    throw new ConversationValidationError();
  const participants = input.participants ?? [];
  if (!Array.isArray(participants) || participants.length > 50)
    throw new ConversationValidationError();
  const normalized = participants.map((participant) => {
    if (!CREATE_PARTICIPANT_TYPES.has(participant.type))
      throw new ConversationValidationError();
    return Object.freeze({
      type: participant.type,
      participantId: identity(participant.participantId, 200),
      displayName: identity(participant.displayName, 300),
    });
  });
  const keys = normalized.map(({ type, participantId }) => `${type}:${participantId}`);
  if (new Set(keys).size !== keys.length) throw new ConversationValidationError();
  return Object.freeze({
    ...input,
    workerName: identity(input.workerName, 300),
    ...(title ? { title } : {}),
    participants: Object.freeze(normalized),
  });
}

export function normalizeMessage(input: AddMessageInput) {
  const content = input.content.trim();
  if (
    !PARTICIPANT_TYPES.has(input.authorType) ||
    !MESSAGE_ROLES.has(input.role) ||
    !content ||
    content.length > 100_000 ||
    (input.relatedTaskId && !UUID.test(input.relatedTaskId))
  )
    throw new ConversationValidationError();
  return Object.freeze({ ...input, authorId: identity(input.authorId, 200), content });
}

export function normalizeToolCall(input: RecordConversationToolCallInput) {
  if (
    (input.taskId && !UUID.test(input.taskId)) ||
    (input.runId && (!input.taskId || !UUID.test(input.runId))) ||
    !TOOL.test(input.toolName) ||
    input.toolName.length > 100 ||
    !TOOL_CALL_STATUSES.has(input.status) ||
    (input.finishedAt !== undefined &&
      (!(input.finishedAt instanceof Date) || Number.isNaN(input.finishedAt.getTime()))) ||
    (input.status === "started" && input.finishedAt !== undefined) ||
    (input.status !== "started" && input.finishedAt === undefined)
  ) throw new ConversationValidationError();
  return Object.freeze({
    ...input,
    externalCallId: identity(input.externalCallId, 200),
  });
}

export function validateContextRequest(workerId: string, conversationId: string, limit: number): void {
  if (!UUID.test(workerId) || !UUID.test(conversationId) || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new ConversationValidationError();
}
