import type { ApprovalStatus } from "./contracts.js";

export class ApprovalValidationError extends Error {
  readonly code = "APPROVAL_VALIDATION";

  constructor(message = "Approval input is invalid") {
    super(message);
    this.name = "ApprovalValidationError";
  }
}

export class ApprovalNotFoundError extends Error {
  readonly code = "APPROVAL_NOT_FOUND";

  constructor() {
    super("Approval request was not found");
    this.name = "ApprovalNotFoundError";
  }
}

export class ApprovalContextError extends Error {
  readonly code = "APPROVAL_CONTEXT_INVALID";

  constructor() {
    super("Approval task context is invalid");
    this.name = "ApprovalContextError";
  }
}

export class ApprovalConflictError extends Error {
  readonly code = "APPROVAL_CONFLICT";

  constructor() {
    super("The task run already has a pending approval");
    this.name = "ApprovalConflictError";
  }
}

export class InvalidApprovalStateError extends Error {
  readonly code = "APPROVAL_STATE_INVALID";

  constructor(action: string, readonly status: ApprovalStatus) {
    super(`Cannot ${action} an approval in ${status} state`);
    this.name = "InvalidApprovalStateError";
  }
}

export class ApprovalNotExpiredError extends Error {
  readonly code = "APPROVAL_NOT_EXPIRED";

  constructor() {
    super("Approval request has not expired");
    this.name = "ApprovalNotExpiredError";
  }
}
