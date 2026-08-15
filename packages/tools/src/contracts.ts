export interface ToolContext {
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly approvalId?: string;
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
  readonly denialCode?: string;
}

export interface ToolAuditStore {
  record(record: ToolAuditRecord): Promise<void>;
}

export interface ToolAuthorizationRequest {
  readonly toolName: string;
  readonly requiredPermissions: readonly string[];
  readonly context: ToolContext;
}

export interface ToolAuthorizationDecision {
  readonly allowed: boolean;
  readonly code: string;
}

export interface ToolAuthorizer {
  authorize(
    request: ToolAuthorizationRequest,
  ): Promise<ToolAuthorizationDecision>;
}

export interface ToolApprovalRequest {
  readonly toolName: string;
  readonly requiredPermissions: readonly string[];
  readonly context: ToolContext;
}

export interface ToolApprovalDecision {
  readonly allowed: boolean;
  readonly code: string;
}

export interface ToolApprovalGate {
  authorize(request: ToolApprovalRequest): Promise<ToolApprovalDecision>;
}
