import {
  InvalidTaskRunStateError,
  InvalidTaskStateError,
  TaskValidationError,
  normalizeCreateTaskInput,
  transitionTaskRunState,
  transitionTaskState,
  validateClaimTaskInput,
  validateFailTaskInput,
} from "@1122/task-core";
import {
  TASK_RUN_STATUSES,
  TASK_STATUSES,
  type TaskRunStatus,
  type TaskStatus,
} from "@1122/task-protocol";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

const taskTransitions = {
  claim: { queued: "running" },
  wait: { running: "waiting" },
  resume: { waiting: "running" },
  complete: { running: "completed" },
  fail: { running: "failed", waiting: "failed" },
  cancel: {
    queued: "cancelled",
    running: "cancelled",
    waiting: "cancelled",
  },
  retry: { failed: "queued" },
} as const;

const runTransitions = {
  start: { pending: "running" },
  wait: { running: "waiting" },
  resume: { waiting: "running" },
  complete: { running: "completed" },
  fail: { pending: "failed", running: "failed", waiting: "failed" },
  cancel: { pending: "cancelled", running: "cancelled", waiting: "cancelled" },
} as const;

describe("task engine state machines", () => {
  it("accepts exactly the canonical task transitions", () => {
    for (const [action, accepted] of Object.entries(taskTransitions)) {
      for (const status of TASK_STATUSES) {
        const expected = accepted[status as keyof typeof accepted] as
          | TaskStatus
          | undefined;
        if (expected) {
          expect(
            transitionTaskState(
              status,
              action as Parameters<typeof transitionTaskState>[1],
            ),
          ).toBe(expected);
        } else {
          expect(() =>
            transitionTaskState(
              status,
              action as Parameters<typeof transitionTaskState>[1],
            ),
          ).toThrowError(InvalidTaskStateError);
        }
      }
    }
  });

  it("accepts exactly the canonical task-run transitions", () => {
    for (const [action, accepted] of Object.entries(runTransitions)) {
      for (const status of TASK_RUN_STATUSES) {
        const expected = accepted[status as keyof typeof accepted] as
          | TaskRunStatus
          | undefined;
        if (expected) {
          expect(
            transitionTaskRunState(
              status,
              action as Parameters<typeof transitionTaskRunState>[1],
            ),
          ).toBe(expected);
        } else {
          expect(() =>
            transitionTaskRunState(
              status,
              action as Parameters<typeof transitionTaskRunState>[1],
            ),
          ).toThrowError(InvalidTaskRunStateError);
        }
      }
    }
  });

  it("normalizes safe inputs and rejects invalid task, runtime, and failure data", () => {
    const normalized = normalizeCreateTaskInput({
      workerId: randomUUID(),
      title: "  Research  ",
      objective: "  Find sourced opportunities  ",
    });
    expect(normalized).toMatchObject({
      title: "Research",
      objective: "Find sourced opportunities",
      priority: 50,
    });
    expect(() => normalizeCreateTaskInput({
      workerId: "not-a-uuid",
      title: "Task",
      objective: "Objective",
    })).toThrowError(TaskValidationError);
    expect(() => normalizeCreateTaskInput({
      workerId: randomUUID(),
      title: "Task",
      objective: "Objective",
      input: { score: Number.NaN },
    })).toThrowError(TaskValidationError);
    expect(() => normalizeCreateTaskInput({
      workerId: randomUUID(),
      title: "Task",
      objective: "Objective",
      priority: 101,
    })).toThrowError(TaskValidationError);
    expect(() => validateClaimTaskInput({
      runtimeProvider: "provider with spaces",
      runtimeProfileVersion: "v1",
    })).toThrowError(TaskValidationError);
    expect(() => validateFailTaskInput({
      error: { code: "BAD CODE", category: "AGENT", retryable: false },
    })).toThrowError(TaskValidationError);
  });
});
