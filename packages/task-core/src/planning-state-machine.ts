import type {
  TaskPlanStatus,
  TaskPlanStepStatus,
} from "@1122/task-protocol";

import {
  InvalidTaskPlanStateError,
  InvalidTaskPlanStepStateError,
} from "./errors.js";

export type TaskPlanAction = "complete" | "fail" | "cancel";
export type TaskPlanStepAction = "start" | "complete" | "fail" | "cancel";

const PLAN_TRANSITIONS: Readonly<
  Record<TaskPlanAction, Partial<Record<TaskPlanStatus, TaskPlanStatus>>>
> = Object.freeze({
  complete: Object.freeze({ active: "completed" }),
  fail: Object.freeze({ active: "failed" }),
  cancel: Object.freeze({ active: "cancelled" }),
});

const STEP_TRANSITIONS: Readonly<
  Record<
    TaskPlanStepAction,
    Partial<Record<TaskPlanStepStatus, TaskPlanStepStatus>>
  >
> = Object.freeze({
  start: Object.freeze({ pending: "in_progress" }),
  complete: Object.freeze({ in_progress: "completed" }),
  fail: Object.freeze({ in_progress: "failed" }),
  cancel: Object.freeze({ pending: "cancelled", in_progress: "cancelled" }),
});

export function transitionTaskPlanState(
  status: TaskPlanStatus,
  action: TaskPlanAction,
): TaskPlanStatus {
  const next = PLAN_TRANSITIONS[action][status];
  if (!next) throw new InvalidTaskPlanStateError(action, status);
  return next;
}

export function transitionTaskPlanStepState(
  status: TaskPlanStepStatus,
  action: TaskPlanStepAction,
): TaskPlanStepStatus {
  const next = STEP_TRANSITIONS[action][status];
  if (!next) throw new InvalidTaskPlanStepStateError(action, status);
  return next;
}
