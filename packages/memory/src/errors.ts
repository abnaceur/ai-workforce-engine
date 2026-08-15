export class MemoryValidationError extends Error {
  readonly code = "MEMORY_VALIDATION";
  constructor(message = "Memory input is invalid") {
    super(message);
    this.name = "MemoryValidationError";
  }
}

export class MemoryNotFoundError extends Error {
  readonly code = "MEMORY_NOT_FOUND";
  constructor() {
    super("Memory entry was not found");
    this.name = "MemoryNotFoundError";
  }
}

export class MemoryReferenceError extends Error {
  readonly code = "MEMORY_REFERENCE_INVALID";
  constructor() {
    super("Memory references are invalid");
    this.name = "MemoryReferenceError";
  }
}
