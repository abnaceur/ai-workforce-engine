import type { JsonValue } from "@1122/task-protocol";

export const APPROVAL_STATUSES = [
  "approval_required",
  "approved",
  "rejected",
  "expired",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export interface ApprovalRequest {
  readonly id: string;
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId?: string;
  readonly reason: string;
  readonly requestSummary: Readonly<Record<string, JsonValue>>;
  readonly status: ApprovalStatus;
  readonly expiresAt: Date;
  readonly resolvedAt?: Date;
  readonly resolvedBy?: string;
  readonly resolutionNote?: string;
  readonly consumedAt?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateApprovalRequestInput {
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId?: string;
  readonly reason: string;
  readonly requestSummary?: Readonly<Record<string, JsonValue>>;
  readonly expiresAt?: Date;
}

export interface ResolveApprovalInput {
  readonly operatorId: string;
  readonly note?: string;
}
