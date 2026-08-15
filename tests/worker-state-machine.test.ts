import {
  InvalidWorkerStateError,
  WORKER_STATUS_EVENT_TYPES,
  WORKER_TRANSITIONS,
  canTransitionWorker,
  transitionWorkerState,
} from "@1122/worker-core";
import { WORKER_STATUSES, type WorkerStatus } from "@1122/worker-protocol";
import { describe, expect, it } from "vitest";

const EXPECTED_TRANSITIONS: Readonly<
  Record<WorkerStatus, readonly WorkerStatus[]>
> = {
  draft: ["provisioning", "paused", "error", "offline"],
  provisioning: ["ready", "paused", "error", "offline"],
  ready: ["idle", "paused", "error", "offline"],
  idle: ["working", "meeting", "paused", "error", "offline"],
  working: ["idle", "waiting", "paused", "error", "offline"],
  waiting: ["working", "paused", "error", "offline"],
  meeting: ["idle", "paused", "error", "offline"],
  paused: ["ready", "error", "offline"],
  error: ["paused", "offline"],
  offline: ["paused", "error"],
};

describe("canonical worker state machine", () => {
  it("accepts every specified transition and rejects every other pair", () => {
    for (const from of WORKER_STATUSES) {
      for (const to of WORKER_STATUSES) {
        const expected = EXPECTED_TRANSITIONS[from].includes(to);
        expect(canTransitionWorker(from, to), `${from} -> ${to}`).toBe(
          expected,
        );

        if (expected) {
          expect(transitionWorkerState(from, to)).toEqual({
            from,
            to,
            eventType: WORKER_STATUS_EVENT_TYPES[to],
          });
        } else {
          expect(() => transitionWorkerState(from, to)).toThrow(
            InvalidWorkerStateError,
          );
        }
      }
    }
  });

  it("keeps the graph and event map immutable", () => {
    expect(Object.isFrozen(WORKER_TRANSITIONS)).toBe(true);
    expect(Object.isFrozen(WORKER_TRANSITIONS.paused)).toBe(true);
    expect(Object.isFrozen(WORKER_STATUS_EVENT_TYPES)).toBe(true);
  });
});
