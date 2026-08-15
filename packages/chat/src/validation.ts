export class ChatValidationError extends Error {
  readonly code = "CHAT_VALIDATION";
  constructor(message: string) {
    super(message);
    this.name = "ChatValidationError";
  }
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SendWorkerMessageInput {
  readonly conversationId?: string;
  readonly operatorId: string;
  readonly operatorName: string;
  readonly content: string;
  readonly attachmentIds?: readonly string[];
  readonly priority?: number;
}

export function normalizeChatInput(
  input: SendWorkerMessageInput,
): Required<Omit<SendWorkerMessageInput, "conversationId" | "priority">> &
  Pick<SendWorkerMessageInput, "conversationId" | "priority"> {
  const operatorId = input.operatorId.trim();
  const operatorName = input.operatorName.trim();
  const content = input.content.trim();
  const attachmentIds = [...new Set(input.attachmentIds ?? [])];
  if (input.conversationId && !UUID.test(input.conversationId))
    throw new ChatValidationError("Conversation id must be a UUID");
  if (
    !operatorId ||
    operatorId.length > 200 ||
    !operatorName ||
    operatorName.length > 200
  )
    throw new ChatValidationError("Operator identity is invalid");
  if (!content || content.length > 20_000)
    throw new ChatValidationError("Message content is invalid");
  if (attachmentIds.length > 20 || attachmentIds.some((id) => !UUID.test(id)))
    throw new ChatValidationError("Attachments must contain at most 20 UUIDs");
  if (
    input.priority !== undefined &&
    (!Number.isInteger(input.priority) ||
      input.priority < 0 ||
      input.priority > 100)
  )
    throw new ChatValidationError("Priority must be an integer from 0 to 100");
  return Object.freeze({
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    operatorId,
    operatorName,
    content,
    attachmentIds: Object.freeze(attachmentIds),
    ...(input.priority === undefined ? {} : { priority: input.priority }),
  });
}
