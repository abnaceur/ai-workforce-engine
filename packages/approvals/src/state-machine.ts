import type { ApprovalStatus } from "./contracts.js";
import { InvalidApprovalStateError } from "./errors.js";

export type ApprovalAction = "approve" | "reject" | "expire";

const TRANSITIONS: Readonly<
  Record<ApprovalAction, Partial<Record<ApprovalStatus, ApprovalStatus>>>
> = Object.freeze({
  approve: Object.freeze({ approval_required: "approved" }),
  reject: Object.freeze({ approval_required: "rejected" }),
  expire: Object.freeze({ approval_required: "expired" }),
});

export function transitionApprovalState(
  status: ApprovalStatus,
  action: ApprovalAction,
): ApprovalStatus {
  const next = TRANSITIONS[action][status];
  if (!next) throw new InvalidApprovalStateError(action, status);
  return next;
}
