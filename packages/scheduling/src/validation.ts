import type { JsonValue } from "@1122/task-protocol";

import type {
  CreateWorkerScheduleInput,
  UpdateWorkerScheduleInput,
} from "./contracts.js";
import { normalizeCron, nextCronRun, validateTimezone } from "./cron.js";
import { SchedulingError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: string, name: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum)
    throw new SchedulingError("SCHEDULE_INVALID", `${name} is invalid`);
  return normalized;
}

function json(value: JsonValue | undefined): void {
  if (value === undefined) return;
  const seen = new WeakSet<object>();
  const visit = (candidate: unknown, depth: number): void => {
    if (depth > 100)
      throw new SchedulingError(
        "SCHEDULE_INVALID",
        "Task input is too deeply nested",
      );
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    )
      return;
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate))
        throw new SchedulingError("SCHEDULE_INVALID", "Task input is invalid");
      return;
    }
    if (typeof candidate !== "object" || seen.has(candidate))
      throw new SchedulingError("SCHEDULE_INVALID", "Task input is invalid");
    const prototype = Object.getPrototypeOf(candidate);
    if (
      !Array.isArray(candidate) &&
      prototype !== Object.prototype &&
      prototype !== null
    )
      throw new SchedulingError("SCHEDULE_INVALID", "Task input is invalid");
    seen.add(candidate);
    const children = Array.isArray(candidate)
      ? candidate
      : Object.values(candidate as Record<string, unknown>);
    children.forEach((child) => visit(child, depth + 1));
    seen.delete(candidate);
  };
  visit(value, 0);
  let encoded: string | undefined;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new SchedulingError("SCHEDULE_INVALID", "Task input is invalid");
  }
  if (!encoded || Buffer.byteLength(encoded) > 1_048_576)
    throw new SchedulingError("SCHEDULE_INVALID", "Task input is invalid");
}

function priority(value = 50): number {
  if (!Number.isInteger(value) || value < 0 || value > 100)
    throw new SchedulingError("SCHEDULE_INVALID", "Priority is invalid");
  return value;
}

export function normalizeCreateSchedule(
  input: CreateWorkerScheduleInput,
  now: Date,
): Readonly<
  Required<
    Pick<
      CreateWorkerScheduleInput,
      | "workerId"
      | "name"
      | "cronExpression"
      | "timezone"
      | "enabled"
      | "taskTitle"
      | "taskObjective"
      | "priority"
    >
  > &
    Pick<CreateWorkerScheduleInput, "taskInput"> & { readonly nextRunAt?: Date }
> {
  if (!UUID.test(input.workerId))
    throw new SchedulingError("SCHEDULE_INVALID", "Worker ID is invalid");
  const cronExpression = normalizeCron(input.cronExpression);
  const timezone = validateTimezone(input.timezone);
  const enabled = input.enabled ?? true;
  if (typeof enabled !== "boolean")
    throw new SchedulingError("SCHEDULE_INVALID", "Enabled state is invalid");
  json(input.taskInput);
  return Object.freeze({
    workerId: input.workerId,
    name: text(input.name, "Schedule name", 200),
    cronExpression,
    timezone,
    enabled,
    taskTitle: text(input.taskTitle, "Task title", 500),
    taskObjective: text(input.taskObjective, "Task objective", 20_000),
    ...(input.taskInput === undefined ? {} : { taskInput: input.taskInput }),
    priority: priority(input.priority),
    ...(enabled
      ? { nextRunAt: nextCronRun(cronExpression, timezone, now) }
      : {}),
  });
}

export function validateUpdateSchedule(input: UpdateWorkerScheduleInput): void {
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)
    throw new SchedulingError(
      "SCHEDULE_INVALID",
      "Schedule version is invalid",
    );
  if (input.name !== undefined) text(input.name, "Schedule name", 200);
  if (input.cronExpression !== undefined) normalizeCron(input.cronExpression);
  if (input.timezone !== undefined) validateTimezone(input.timezone);
  if (input.taskTitle !== undefined) text(input.taskTitle, "Task title", 500);
  if (input.taskObjective !== undefined)
    text(input.taskObjective, "Task objective", 20_000);
  if (input.priority !== undefined) priority(input.priority);
  json(input.taskInput);
}

export function validateScheduleId(id: string): void {
  if (!UUID.test(id))
    throw new SchedulingError("SCHEDULE_INVALID", "Schedule ID is invalid");
}
