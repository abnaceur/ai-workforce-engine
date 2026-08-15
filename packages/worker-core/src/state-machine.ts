import type { WorkerLifecycleEventType } from "@1122/events";
import type { WorkerStatus } from "@1122/worker-protocol";

import { InvalidWorkerStateError } from "./errors.js";

export const WORKER_STATUS_EVENT_TYPES = Object.freeze({
  draft: "worker.drafted",
  provisioning: "worker.provisioning",
  ready: "worker.ready",
  idle: "worker.idle",
  working: "worker.started",
  waiting: "worker.waiting",
  meeting: "worker.meeting",
  paused: "worker.paused",
  error: "worker.error",
  offline: "worker.offline",
} satisfies Readonly<Record<WorkerStatus, WorkerLifecycleEventType>>);

const ALL_STATUSES: readonly WorkerStatus[] = [
  "draft",
  "provisioning",
  "ready",
  "idle",
  "working",
  "waiting",
  "meeting",
  "paused",
  "error",
  "offline",
];

function allExcept(status: WorkerStatus): readonly WorkerStatus[] {
  return ALL_STATUSES.filter((candidate) => candidate !== status);
}

export const WORKER_TRANSITIONS = Object.freeze({
  draft: Object.freeze([]),
  provisioning: Object.freeze(["draft"]),
  ready: Object.freeze(["provisioning", "paused"]),
  idle: Object.freeze(["ready", "working", "meeting"]),
  working: Object.freeze(["idle", "waiting"]),
  waiting: Object.freeze(["working"]),
  meeting: Object.freeze(["idle"]),
  paused: Object.freeze(allExcept("paused")),
  error: Object.freeze(allExcept("error")),
  offline: Object.freeze(allExcept("offline")),
} satisfies Readonly<Record<WorkerStatus, readonly WorkerStatus[]>>);

export interface WorkerStateTransition {
  readonly from: WorkerStatus;
  readonly to: WorkerStatus;
  readonly eventType: WorkerLifecycleEventType;
}

export function canTransitionWorker(
  from: WorkerStatus,
  to: WorkerStatus,
): boolean {
  const acceptedSources: readonly WorkerStatus[] = WORKER_TRANSITIONS[to];
  return acceptedSources.includes(from);
}

export function transitionWorkerState(
  from: WorkerStatus,
  to: WorkerStatus,
): WorkerStateTransition {
  if (!canTransitionWorker(from, to))
    throw new InvalidWorkerStateError(`transition to ${to}`, from);

  return Object.freeze({
    from,
    to,
    eventType: WORKER_STATUS_EVENT_TYPES[to],
  });
}
