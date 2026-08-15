import type { JsonValue } from "@1122/task-protocol";

import type {
  CreateApprovalRequestInput,
  ResolveApprovalInput,
} from "./contracts.js";
import { ApprovalValidationError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTION = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;
const RESOURCE_TYPE = /^[a-z][a-z0-9_-]{0,99}$/;

function boundedJsonObject(
  value: Readonly<Record<string, JsonValue>>,
): Readonly<Record<string, JsonValue>> {
  if (Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
    throw new ApprovalValidationError("Approval summary must be an object");
  const seen = new WeakSet<object>();
  const visit = (candidate: unknown, depth: number): void => {
    if (depth > 50) throw new ApprovalValidationError("Approval summary is too deep");
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    )
      return;
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate)) throw new ApprovalValidationError();
      return;
    }
    if (typeof candidate !== "object" || seen.has(candidate))
      throw new ApprovalValidationError();
    const prototype = Object.getPrototypeOf(candidate);
    if (!Array.isArray(candidate) && prototype !== Object.prototype && prototype !== null)
      throw new ApprovalValidationError();
    seen.add(candidate);
    for (const child of Array.isArray(candidate)
      ? candidate
      : Object.values(candidate as Record<string, unknown>))
      visit(child, depth + 1);
    seen.delete(candidate);
  };
  visit(value, 0);
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > 65_536)
    throw new ApprovalValidationError("Approval summary is too large");
  return Object.freeze({ ...value });
}

export function validateApprovalId(id: string): void {
  if (!UUID.test(id)) throw new ApprovalValidationError("Approval id must be a UUID");
}

export function normalizeCreateApprovalInput(
  input: CreateApprovalRequestInput,
  now = new Date(),
): Required<
  Pick<
    CreateApprovalRequestInput,
    | "workerId"
    | "taskId"
    | "runId"
    | "action"
    | "resourceType"
    | "reason"
    | "requestSummary"
    | "expiresAt"
  >
> & Pick<CreateApprovalRequestInput, "resourceId"> {
  if (!UUID.test(input.workerId) || !UUID.test(input.taskId) || !UUID.test(input.runId))
    throw new ApprovalValidationError("Approval references must be UUIDs");
  const action = input.action.trim();
  const resourceType = input.resourceType.trim();
  const resourceId = input.resourceId?.trim();
  const reason = input.reason.trim();
  const expiresAt = input.expiresAt ?? new Date(now.getTime() + 86_400_000);
  if (
    !ACTION.test(action) ||
    action.length > 100 ||
    !RESOURCE_TYPE.test(resourceType) ||
    (resourceId !== undefined && (!resourceId || resourceId.length > 500)) ||
    !reason ||
    reason.length > 2_000 ||
    !(expiresAt instanceof Date) ||
    !Number.isFinite(expiresAt.getTime()) ||
    expiresAt.getTime() <= now.getTime() ||
    expiresAt.getTime() > now.getTime() + 30 * 86_400_000
  )
    throw new ApprovalValidationError();
  return Object.freeze({
    workerId: input.workerId,
    taskId: input.taskId,
    runId: input.runId,
    action,
    resourceType,
    ...(resourceId === undefined ? {} : { resourceId }),
    reason,
    requestSummary: boundedJsonObject(input.requestSummary ?? {}),
    expiresAt: new Date(expiresAt),
  });
}

export function normalizeResolutionInput(
  input: ResolveApprovalInput,
): ResolveApprovalInput {
  const operatorId = input.operatorId.trim();
  const note = input.note?.trim();
  if (
    !operatorId ||
    operatorId.length > 200 ||
    (note !== undefined && note.length > 2_000)
  )
    throw new ApprovalValidationError();
  return Object.freeze({
    operatorId,
    ...(note === undefined ? {} : { note }),
  });
}
