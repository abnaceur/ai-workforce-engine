export type WorkerErrorCode =
  | "WORKER_NOT_FOUND"
  | "DUPLICATE_WORKER_SLUG"
  | "INVALID_WORKER_REFERENCE"
  | "INVALID_WORKER_STATE";

export class WorkerError extends Error {
  constructor(
    readonly code: WorkerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "WorkerError";
  }
}

export class WorkerNotFoundError extends WorkerError {
  constructor(workerId: string) {
    super("WORKER_NOT_FOUND", `Worker ${workerId} was not found`);
    this.name = "WorkerNotFoundError";
  }
}

export class DuplicateWorkerSlugError extends WorkerError {
  constructor(slug: string) {
    super("DUPLICATE_WORKER_SLUG", `Worker slug ${slug} is already in use`);
    this.name = "DuplicateWorkerSlugError";
  }
}

export class InvalidWorkerReferenceError extends WorkerError {
  constructor() {
    super(
      "INVALID_WORKER_REFERENCE",
      "Worker references an unavailable domain or configuration",
    );
    this.name = "InvalidWorkerReferenceError";
  }
}

export class InvalidWorkerStateError extends WorkerError {
  constructor(action: string, status: string) {
    super(
      "INVALID_WORKER_STATE",
      `Cannot ${action} a worker with status ${status}`,
    );
    this.name = "InvalidWorkerStateError";
  }
}
