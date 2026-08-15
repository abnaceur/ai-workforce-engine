export class KnowledgeError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "KnowledgeError";
  }
}

export class KnowledgeValidationError extends KnowledgeError {
  constructor() { super("KNOWLEDGE_VALIDATION", "Knowledge resource input is invalid"); }
}
export class KnowledgeReferenceError extends KnowledgeError {
  constructor() { super("KNOWLEDGE_REFERENCE_INVALID", "Knowledge resource reference is invalid"); }
}
export class KnowledgeVersionConflictError extends KnowledgeError {
  constructor() { super("KNOWLEDGE_VERSION_CONFLICT", "Knowledge resource version conflicts with its immutable history"); }
}
export class KnowledgeNotFoundError extends KnowledgeError {
  constructor() { super("KNOWLEDGE_NOT_FOUND", "Knowledge resource was not found"); }
}
export class KnowledgeSourceError extends KnowledgeError {
  constructor() { super("KNOWLEDGE_SOURCE_INVALID", "Knowledge source could not be loaded as verified text"); }
}
