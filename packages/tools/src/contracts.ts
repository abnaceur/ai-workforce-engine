export interface ToolContext {
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly signal: AbortSignal;
}

export interface ToolResult<Output = unknown> {
  readonly output: Output;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface WorkerTool<Input = unknown, Output = unknown> {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly string[];
  execute(input: Input, context: ToolContext): Promise<ToolResult<Output>>;
}

export interface ToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly string[];
}

export interface ToolAuditRecord {
  readonly toolCallId: string;
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly toolName: string;
  readonly result: "success" | "failure" | "denied";
  readonly durationMs: number;
  readonly errorClass?: string;
}

export interface ToolAuditStore {
  record(record: ToolAuditRecord): Promise<void>;
}
