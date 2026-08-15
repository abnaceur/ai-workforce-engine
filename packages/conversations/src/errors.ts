export class ConversationValidationError extends Error {
  readonly code = "CONVERSATION_VALIDATION";
  constructor(message = "Conversation input is invalid") {
    super(message);
    this.name = "ConversationValidationError";
  }
}
export class ConversationNotFoundError extends Error {
  readonly code = "CONVERSATION_NOT_FOUND";
  constructor() {
    super("Conversation was not found");
    this.name = "ConversationNotFoundError";
  }
}
export class ConversationReferenceError extends Error {
  readonly code = "CONVERSATION_REFERENCE_INVALID";
  constructor() {
    super("Conversation references are invalid");
    this.name = "ConversationReferenceError";
  }
}
