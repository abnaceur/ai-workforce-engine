import type {
  ClaimTaskInput,
  CompleteTaskPlanStepInput,
  CreateTaskPlanInput,
  CreateTaskInput,
  FailTaskPlanStepInput,
  FailTaskInput,
  JsonValue,
} from "@1122/task-protocol";

import { TaskValidationError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NAME = /^[a-z0-9][a-z0-9._-]*$/i;

function validateJson(value: JsonValue | undefined, name: string): void {
  if (value === undefined) return;
  const seen = new WeakSet<object>();
  const visit = (candidate: unknown, depth: number): void => {
    if (depth > 100) throw new TaskValidationError(`${name} is too deeply nested`);
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    )
      return;
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate))
        throw new TaskValidationError(`${name} contains a non-finite number`);
      return;
    }
    if (typeof candidate !== "object")
      throw new TaskValidationError(`${name} contains a non-JSON value`);
    if (seen.has(candidate))
      throw new TaskValidationError(`${name} contains a cycle`);
    const prototype = Object.getPrototypeOf(candidate);
    if (!Array.isArray(candidate) && prototype !== Object.prototype && prototype !== null)
      throw new TaskValidationError(`${name} contains a non-JSON object`);
    seen.add(candidate);
    const children = Array.isArray(candidate)
      ? candidate
      : Object.values(candidate as Record<string, unknown>);
    for (const child of children) visit(child, depth + 1);
    seen.delete(candidate);
  };
  visit(value, 0);
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new TaskValidationError(`${name} must be valid JSON`);
  }
  if (encoded === undefined || Buffer.byteLength(encoded) > 1_048_576)
    throw new TaskValidationError(`${name} exceeds the JSON size limit`);
}

export function validateTaskId(id: string): void {
  if (!UUID.test(id)) throw new TaskValidationError("Task id must be a UUID");
}

export function normalizeCreateTaskInput(
  input: CreateTaskInput,
): Required<Pick<CreateTaskInput, "workerId" | "title" | "objective" | "priority">> &
  Omit<CreateTaskInput, "title" | "objective" | "priority"> {
  if (!UUID.test(input.workerId) || (input.parentTaskId && !UUID.test(input.parentTaskId)))
    throw new TaskValidationError("Task references must be UUIDs");
  const title = input.title.trim();
  const objective = input.objective.trim();
  if (!title || title.length > 500 || !objective || objective.length > 20_000)
    throw new TaskValidationError("Task title or objective is invalid");
  const priority = input.priority ?? 50;
  if (!Number.isInteger(priority) || priority < 0 || priority > 100)
    throw new TaskValidationError("Task priority must be an integer from 0 to 100");
  const idempotencyKey = input.idempotencyKey?.trim();
  if (
    idempotencyKey !== undefined &&
    (!idempotencyKey ||
      idempotencyKey.length > 200 ||
      [...idempotencyKey].some((character) => {
        const code = character.charCodeAt(0);
        return code <= 31 || code === 127;
      }))
  )
    throw new TaskValidationError("Task idempotency key is invalid");
  validateJson(input.input, "Task input");
  return Object.freeze({
    ...input,
    title,
    objective,
    priority,
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
  });
}

export function validateClaimTaskInput(input: ClaimTaskInput): void {
  if (
    !NAME.test(input.runtimeProvider) ||
    input.runtimeProvider.length > 100 ||
    !NAME.test(input.runtimeProfileVersion) ||
    input.runtimeProfileVersion.length > 200
  )
    throw new TaskValidationError("Task runtime identity is invalid");
  validateJson(input.contextSnapshot, "Task context snapshot");
}

export function validateFailTaskInput(input: FailTaskInput): void {
  if (
    !NAME.test(input.error.code) ||
    input.error.code.length > 100 ||
    !NAME.test(input.error.category) ||
    input.error.category.length > 100 ||
    typeof input.error.retryable !== "boolean" ||
    (input.error.message !== undefined && input.error.message.length > 2_000)
  )
    throw new TaskValidationError("Task failure is invalid");
}

export function validateWaitReason(reason: string): string {
  const normalized = reason.trim();
  if (!normalized || normalized.length > 1_000)
    throw new TaskValidationError("Task wait reason is invalid");
  return normalized;
}

export function validateOutput(output: JsonValue | undefined): void {
  validateJson(output, "Task output");
}

export function normalizeCreateTaskPlanInput(
  input: CreateTaskPlanInput,
): CreateTaskPlanInput {
  const summary = input.summary.trim();
  if (!summary || summary.length > 10_000)
    throw new TaskValidationError("Task plan summary is invalid");
  if (!Array.isArray(input.steps) || input.steps.length < 2 || input.steps.length > 50)
    throw new TaskValidationError("Task plan must contain between 2 and 50 steps");
  const steps = input.steps.map((step) => {
    if (!step || typeof step !== "object")
      throw new TaskValidationError("Task plan step is invalid");
    const title = step.title.trim();
    const objective = step.objective.trim();
    if (
      !title ||
      title.length > 300 ||
      !objective ||
      objective.length > 5_000
    )
      throw new TaskValidationError("Task plan step is invalid");
    return Object.freeze({ title, objective });
  });
  return Object.freeze({ summary, steps: Object.freeze(steps) });
}

export function validateCompleteTaskPlanStepInput(
  input: CompleteTaskPlanStepInput,
): void {
  validateJson(input.output, "Task plan step output");
}

export function validateFailTaskPlanStepInput(
  input: FailTaskPlanStepInput,
): void {
  validateFailTaskInput(input);
}
