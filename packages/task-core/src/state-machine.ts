import type { TaskRunStatus, TaskStatus } from "@1122/task-protocol";

import {
  InvalidTaskRunStateError,
  InvalidTaskStateError,
} from "./errors.js";

export type TaskAction =
  | "claim"
  | "wait"
  | "resume"
  | "complete"
  | "fail"
  | "cancel"
  | "retry";

export type TaskRunAction =
  | "start"
  | "wait"
  | "resume"
  | "complete"
  | "fail"
  | "cancel";

const TASK_TRANSITIONS = Object.freeze({
  claim: Object.freeze({
    from: Object.freeze(["queued"] as const),
    to: "running",
  }),
  wait: Object.freeze({
    from: Object.freeze(["running"] as const),
    to: "waiting",
  }),
  resume: Object.freeze({
    from: Object.freeze(["waiting"] as const),
    to: "running",
  }),
  complete: Object.freeze({
    from: Object.freeze(["running"] as const),
    to: "completed",
  }),
  fail: Object.freeze({
    from: Object.freeze(["running", "waiting"] as const),
    to: "failed",
  }),
  cancel: Object.freeze({
    from: Object.freeze(["queued", "running", "waiting"] as const),
    to: "cancelled",
  }),
  retry: Object.freeze({
    from: Object.freeze(["failed"] as const),
    to: "queued",
  }),
} satisfies Readonly<
  Record<TaskAction, { readonly from: readonly TaskStatus[]; readonly to: TaskStatus }>
>);

const TASK_RUN_TRANSITIONS = Object.freeze({
  start: Object.freeze({
    from: Object.freeze(["pending"] as const),
    to: "running",
  }),
  wait: Object.freeze({
    from: Object.freeze(["running"] as const),
    to: "waiting",
  }),
  resume: Object.freeze({
    from: Object.freeze(["waiting"] as const),
    to: "running",
  }),
  complete: Object.freeze({
    from: Object.freeze(["running"] as const),
    to: "completed",
  }),
  fail: Object.freeze({
    from: Object.freeze(["pending", "running", "waiting"] as const),
    to: "failed",
  }),
  cancel: Object.freeze({
    from: Object.freeze(["pending", "running", "waiting"] as const),
    to: "cancelled",
  }),
} satisfies Readonly<
  Record<
    TaskRunAction,
    { readonly from: readonly TaskRunStatus[]; readonly to: TaskRunStatus }
  >
>);

export function transitionTaskState(
  status: TaskStatus,
  action: TaskAction,
): TaskStatus {
  const transition = TASK_TRANSITIONS[action];
  const accepted = transition.from as readonly TaskStatus[];
  if (!accepted.includes(status))
    throw new InvalidTaskStateError(action, status);
  return transition.to;
}

export function transitionTaskRunState(
  status: TaskRunStatus,
  action: TaskRunAction,
): TaskRunStatus {
  const transition = TASK_RUN_TRANSITIONS[action];
  const accepted = transition.from as readonly TaskRunStatus[];
  if (!accepted.includes(status))
    throw new InvalidTaskRunStateError(action, status);
  return transition.to;
}
