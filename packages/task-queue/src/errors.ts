export class TaskQueueError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "TaskQueueError";
  }
}

export class TaskQueueTimeoutError extends TaskQueueError {
  constructor() {
    super("TASK_QUEUE_TIMEOUT", "Task queue execution timed out", true);
    this.name = "TaskQueueTimeoutError";
  }
}

export class TaskQueueCancelledError extends TaskQueueError {
  constructor() {
    super("TASK_QUEUE_CANCELLED", "Task queue execution was cancelled", false);
    this.name = "TaskQueueCancelledError";
  }
}
