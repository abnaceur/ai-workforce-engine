export interface TaskQueueMessage {
  readonly schemaVersion: 1;
  readonly taskId: string;
  readonly workerId: string;
  readonly enqueuedAt: string;
}

export interface EnqueueTaskInput {
  readonly taskId: string;
  readonly workerId: string;
  readonly priority: number;
}

export interface EnqueuedTask {
  readonly jobId: string;
  readonly deduplicated: boolean;
}

export type TaskQueueJobState =
  | "completed"
  | "failed"
  | "delayed"
  | "active"
  | "waiting"
  | "waiting-children"
  | "prioritized"
  | "unknown";

export type TaskCancellationResult =
  | "not-found"
  | "cancelled"
  | "requested"
  | "terminal";

export interface TaskQueueExecutionContext extends TaskQueueMessage {
  readonly jobId: string;
  readonly attempt: number;
  readonly signal: AbortSignal;
}

export type TaskQueueHandler = (
  context: TaskQueueExecutionContext,
) => Promise<void>;

export interface DeadLetterTask extends TaskQueueMessage {
  readonly originalJobId: string;
  readonly attemptsMade: number;
  readonly errorCode: string;
  readonly failedAt: string;
}

export type TaskQueueTelemetryEvent =
  | "task_queue.enqueued"
  | "task_queue.deduplicated"
  | "task_queue.started"
  | "task_queue.completed"
  | "task_queue.retrying"
  | "task_queue.dead_lettered"
  | "task_queue.cancelled"
  | "task_queue.timed_out"
  | "task_queue.worker_error";

export interface TaskQueueTelemetry {
  record(
    event: TaskQueueTelemetryEvent,
    attributes: Readonly<Record<string, string | number | boolean>>,
  ): void | Promise<void>;
}

export const NOOP_TASK_QUEUE_TELEMETRY: TaskQueueTelemetry = Object.freeze({
  record: () => undefined,
});
