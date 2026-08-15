export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type AgentRunStatus =
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentRuntimeDescriptor {
  readonly provider: string;
  readonly version: string;
  readonly capabilities: readonly string[];
}

export interface AgentTaskIdentity {
  readonly taskId: string;
  readonly workerId: string;
  readonly title: string;
  readonly objective: string;
  readonly input?: JsonValue;
}

export interface AgentContextSection {
  readonly name: string;
  readonly content: JsonValue;
}

export interface StartAgentTaskRequest {
  readonly task: AgentTaskIdentity;
  readonly runtimeProfileId: string;
  readonly context: readonly AgentContextSection[];
  readonly signal: AbortSignal;
}

export interface ContinueAgentTaskRequest {
  readonly runId: string;
  readonly taskId: string;
  readonly workerId: string;
  readonly runtimeProfileId: string;
  readonly continuation: JsonValue;
  readonly signal: AbortSignal;
}

export interface CancelAgentRunRequest {
  readonly runId: string;
  readonly reason?: string;
}

export interface AgentUsage {
  readonly quantities: Readonly<Record<string, number>>;
  readonly metadata?: Readonly<Record<string, JsonPrimitive>>;
}

export interface AgentRunError {
  readonly code: string;
  readonly category: string;
  readonly retryable: boolean;
}

export type AgentToolCallStatus =
  | "started"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentToolCall {
  readonly id: string;
  readonly name: string;
  readonly status: AgentToolCallStatus;
  readonly startedAt: Date;
  readonly finishedAt?: Date;
}

export interface AgentRun {
  readonly id: string;
  readonly provider: string;
  readonly taskId: string;
  readonly workerId: string;
  readonly status: AgentRunStatus;
  readonly startedAt: Date;
  readonly finishedAt?: Date;
  readonly output?: JsonValue;
  readonly usage?: AgentUsage;
  readonly error?: AgentRunError;
  readonly toolCalls?: readonly AgentToolCall[];
}

export interface AgentRuntime {
  readonly descriptor: AgentRuntimeDescriptor;
  startTask(request: StartAgentTaskRequest): Promise<AgentRun>;
  continueTask(request: ContinueAgentTaskRequest): Promise<AgentRun>;
  cancel(request: CancelAgentRunRequest): Promise<void>;
}
