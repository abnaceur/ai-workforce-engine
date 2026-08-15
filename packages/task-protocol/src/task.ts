export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export const TASK_STATUSES = [
  "queued",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_RUN_STATUSES = [
  "pending",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskRunStatus = (typeof TASK_RUN_STATUSES)[number];

export interface Task {
  readonly id: string;
  readonly workerId: string;
  readonly parentTaskId?: string;
  readonly title: string;
  readonly objective: string;
  readonly input?: JsonValue;
  readonly priority: number;
  readonly status: TaskStatus;
  readonly idempotencyKey?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly completedAt?: Date;
}

export interface TaskRunError {
  readonly code: string;
  readonly category: string;
  readonly retryable: boolean;
  readonly message?: string;
}

export interface TaskRun {
  readonly id: string;
  readonly taskId: string;
  readonly attempt: number;
  readonly status: TaskRunStatus;
  readonly runtimeProvider: string;
  readonly runtimeProfileVersion: string;
  readonly contextSnapshot: Readonly<Record<string, JsonValue>>;
  readonly output?: JsonValue;
  readonly error?: TaskRunError;
  readonly startedAt?: Date;
  readonly finishedAt?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateTaskInput {
  readonly workerId: string;
  readonly parentTaskId?: string;
  readonly title: string;
  readonly objective: string;
  readonly input?: JsonValue;
  readonly priority?: number;
  readonly idempotencyKey?: string;
}

export interface ClaimTaskInput {
  readonly runtimeProvider: string;
  readonly runtimeProfileVersion: string;
  readonly contextSnapshot?: Readonly<Record<string, JsonValue>>;
}

export interface FailTaskInput {
  readonly error: TaskRunError;
}
