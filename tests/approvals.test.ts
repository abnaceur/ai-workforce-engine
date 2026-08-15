import {
  APPROVAL_STATUSES,
  ApprovalValidationError,
  InvalidApprovalStateError,
  normalizeCreateApprovalInput,
  transitionApprovalState,
} from "@1122/approvals";
import { requiresHumanApproval } from "@1122/tools";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

const transitions = {
  approve: { approval_required: "approved" },
  reject: { approval_required: "rejected" },
  expire: { approval_required: "expired" },
} as const;

describe("human approval contracts", () => {
  it("accepts exactly one resolution from the required state", () => {
    for (const [action, accepted] of Object.entries(transitions)) {
      for (const status of APPROVAL_STATUSES) {
        const expected = accepted[status as keyof typeof accepted];
        if (expected)
          expect(transitionApprovalState(
            status,
            action as Parameters<typeof transitionApprovalState>[1],
          )).toBe(expected);
        else
          expect(() => transitionApprovalState(
            status,
            action as Parameters<typeof transitionApprovalState>[1],
          )).toThrowError(InvalidApprovalStateError);
      }
    }
  });

  it("normalizes bounded requests and rejects unsafe references and summaries", () => {
    const now = new Date("2026-08-15T00:00:00.000Z");
    expect(normalizeCreateApprovalInput({
      workerId: randomUUID(),
      taskId: randomUUID(),
      runId: randomUUID(),
      action: " social.publish ",
      resourceType: "post",
      reason: " Publish the approved campaign ",
      requestSummary: { channel: "linkedin" },
    }, now)).toMatchObject({
      action: "social.publish",
      reason: "Publish the approved campaign",
      requestSummary: { channel: "linkedin" },
      expiresAt: new Date("2026-08-16T00:00:00.000Z"),
    });
    expect(() => normalizeCreateApprovalInput({
      workerId: "not-a-uuid",
      taskId: randomUUID(),
      runId: randomUUID(),
      action: "social.publish",
      resourceType: "post",
      reason: "Publish",
    }, now)).toThrowError(ApprovalValidationError);
    expect(() => normalizeCreateApprovalInput({
      workerId: randomUUID(),
      taskId: randomUUID(),
      runId: randomUUID(),
      action: "social.publish",
      resourceType: "post",
      reason: "Publish",
      requestSummary: { cost: Number.NaN },
    }, now)).toThrowError(ApprovalValidationError);
  });

  it("classifies external side effects as approval-required", () => {
    expect(requiresHumanApproval("social.publish", ["social.publish"])).toBe(true);
    expect(requiresHumanApproval("storage.remove", ["filesystem.delete"])).toBe(true);
    expect(requiresHumanApproval("research.read", ["browser.navigate"])).toBe(false);
  });
});
