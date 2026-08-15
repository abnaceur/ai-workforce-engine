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

export const TASK_PLAN_STATUSES = [
  "active",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskPlanStatus = (typeof TASK_PLAN_STATUSES)[number];

export const TASK_PLAN_STEP_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskPlanStepStatus = (typeof TASK_PLAN_STEP_STATUSES)[number];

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

export interface TaskPlanStep {
  readonly id: string;
  readonly planId: string;
  readonly position: number;
  readonly title: string;
  readonly objective: string;
  readonly status: TaskPlanStepStatus;
  readonly output?: JsonValue;
  readonly error?: TaskRunError;
  readonly startedAt?: Date;
  readonly finishedAt?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TaskPlan {
  readonly id: string;
  readonly taskId: string;
  readonly runId: string;
  readonly summary: string;
  readonly status: TaskPlanStatus;
  readonly progress: number;
  readonly steps: readonly TaskPlanStep[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly completedAt?: Date;
}

export interface CreateTaskPlanStepInput {
  readonly title: string;
  readonly objective: string;
}

export interface CreateTaskPlanInput {
  readonly summary: string;
  readonly steps: readonly CreateTaskPlanStepInput[];
}

export interface CompleteTaskPlanStepInput {
  readonly output?: JsonValue;
}

export interface FailTaskPlanStepInput {
  readonly error: TaskRunError;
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
