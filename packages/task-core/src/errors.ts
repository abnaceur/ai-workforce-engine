import type { TaskRunStatus, TaskStatus } from "@1122/task-protocol";

export class TaskNotFoundError extends Error {
  readonly code = "TASK_NOT_FOUND";

  constructor() {
    super("Task was not found");
    this.name = "TaskNotFoundError";
  }
}

export class TaskRunNotFoundError extends Error {
  readonly code = "TASK_RUN_NOT_FOUND";

  constructor() {
    super("Task run was not found");
    this.name = "TaskRunNotFoundError";
  }
}

export class InvalidTaskStateError extends Error {
  readonly code = "TASK_STATE_INVALID";

  constructor(action: string, readonly status: TaskStatus) {
    super(`Cannot ${action} a task in ${status} state`);
    this.name = "InvalidTaskStateError";
  }
}

export class InvalidTaskRunStateError extends Error {
  readonly code = "TASK_RUN_STATE_INVALID";

  constructor(action: string, readonly status: TaskRunStatus) {
    super(`Cannot ${action} a task run in ${status} state`);
    this.name = "InvalidTaskRunStateError";
  }
}

export class TaskValidationError extends Error {
  readonly code = "TASK_VALIDATION";

  constructor(message = "Task input is invalid") {
    super(message);
    this.name = "TaskValidationError";
  }
}

export class TaskReferenceError extends Error {
  readonly code = "TASK_REFERENCE_INVALID";

  constructor() {
    super("Task references are invalid");
    this.name = "TaskReferenceError";
  }
}

export class DuplicateTaskIdempotencyError extends Error {
  readonly code = "TASK_IDEMPOTENCY_CONFLICT";

  constructor() {
    super("Task idempotency key already exists for this worker");
    this.name = "DuplicateTaskIdempotencyError";
  }
}
