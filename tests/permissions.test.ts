import { evaluateToolPermissions } from "@1122/auth";
import { describe, expect, it } from "vitest";

const permission = "shell.execute";
const allowed = {
  requiredPermissions: [permission],
  declaredToolPermissions: [permission],
  assignedToolPermissions: [permission],
  policies: [
    { scope: "platform", permission, effect: "allow" },
    { scope: "worker", permission, effect: "allow" },
  ],
} as const;

describe("deny-by-default permission evaluation", () => {
  it("requires platform, principal, declared-tool, and assignment allows", () => {
    expect(evaluateToolPermissions(allowed)).toEqual({
      allowed: true,
      code: "ALLOWED",
    });
    expect(evaluateToolPermissions({ ...allowed, policies: [] })).toMatchObject(
      { allowed: false },
    );
    expect(
      evaluateToolPermissions({ ...allowed, assignedToolPermissions: [] }),
    ).toMatchObject({ allowed: false, code: "TOOL_NOT_ASSIGNED" });
    expect(
      evaluateToolPermissions({ ...allowed, declaredToolPermissions: [] }),
    ).toMatchObject({ allowed: false, code: "TOOL_POLICY_MISMATCH" });
  });

  it.each(["platform", "domain", "worker", "task"] as const)(
    "lets an explicit %s deny override every allow",
    (scope) => {
      expect(
        evaluateToolPermissions({
          ...allowed,
          policies: [
            ...allowed.policies,
            { scope, permission, effect: "deny" },
          ],
        }),
      ).toEqual({ allowed: false, code: "EXPLICIT_DENY" });
    },
  );

  it("prevents task and tool scopes from escalating a principal", () => {
    expect(
      evaluateToolPermissions({
        ...allowed,
        policies: [
          { scope: "platform", permission, effect: "allow" },
          { scope: "task", permission, effect: "allow" },
        ],
      }),
    ).toEqual({ allowed: false, code: "PRINCIPAL_DENY_DEFAULT" });
  });

  it("requires every permission requested by a multi-permission tool", () => {
    expect(
      evaluateToolPermissions({
        ...allowed,
        requiredPermissions: [permission, "filesystem.write"],
      }),
    ).toMatchObject({ allowed: false });
  });
});
