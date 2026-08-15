export class ToolRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolRegistryError";
  }
}

export class ToolNotFoundError extends Error {
  constructor(toolName: string) {
    super(`Tool ${toolName} is not registered`);
    this.name = "ToolNotFoundError";
  }
}

export class ToolAuditError extends Error {
  constructor(readonly cause: unknown) {
    super("Tool execution could not be audited");
    this.name = "ToolAuditError";
  }
}

export class ToolResultError extends Error {
  constructor(toolName: string) {
    super(`Tool ${toolName} returned an invalid result`);
    this.name = "ToolResultError";
  }
}

export class ToolPermissionError extends Error {
  constructor(readonly code: string) {
    super("Tool execution is not permitted");
    this.name = "ToolPermissionError";
  }
}
