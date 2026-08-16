export type WorkerErrorCode =
  | "WORKER_NOT_FOUND"
  | "DUPLICATE_WORKER_SLUG"
  | "INVALID_WORKER_REFERENCE"
  | "INVALID_WORKER_STATE"
  | "WORKER_NOT_READY";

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

export class WorkerNotReadyError extends WorkerError {
  constructor() {
    super(
      "WORKER_NOT_READY",
      "Worker recruitment readiness must pass before activation",
    );
    this.name = "WorkerNotReadyError";
  }
}

export type DomainErrorCode =
  | "DOMAIN_NOT_FOUND"
  | "DUPLICATE_DOMAIN_SLUG"
  | "DOMAIN_VERSION_CONFLICT"
  | "DOMAIN_IN_USE";

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class DomainNotFoundError extends DomainError {
  constructor(domainId: string) {
    super("DOMAIN_NOT_FOUND", `Domain ${domainId} was not found`);
    this.name = "DomainNotFoundError";
  }
}

export class DuplicateDomainSlugError extends DomainError {
  constructor(slug: string) {
    super("DUPLICATE_DOMAIN_SLUG", `Domain slug ${slug} is already in use`);
    this.name = "DuplicateDomainSlugError";
  }
}

export class DomainVersionConflictError extends DomainError {
  constructor(expected: number, actual: number) {
    super(
      "DOMAIN_VERSION_CONFLICT",
      `Domain version ${expected} is stale; current version is ${actual}`,
    );
    this.name = "DomainVersionConflictError";
  }
}

export class DomainInUseError extends DomainError {
  constructor(domainId: string) {
    super(
      "DOMAIN_IN_USE",
      `Domain ${domainId} is assigned to an active worker`,
    );
    this.name = "DomainInUseError";
  }
}
