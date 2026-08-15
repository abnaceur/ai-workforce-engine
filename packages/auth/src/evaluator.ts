import type { ToolAuthorizationDecision } from "@1122/tools";

export type PermissionScope = "platform" | "domain" | "worker" | "task";
export type PermissionEffect = "allow" | "deny";

export interface ApplicablePermissionPolicy {
  readonly scope: PermissionScope;
  readonly permission: string;
  readonly effect: PermissionEffect;
}

export interface PermissionEvaluationInput {
  readonly requiredPermissions: readonly string[];
  readonly declaredToolPermissions: readonly string[];
  readonly assignedToolPermissions: readonly string[];
  readonly policies: readonly ApplicablePermissionPolicy[];
}

function hasPolicy(
  policies: readonly ApplicablePermissionPolicy[],
  permission: string,
  effect: PermissionEffect,
  scopes?: readonly PermissionScope[],
): boolean {
  return policies.some(
    (policy) =>
      policy.permission === permission &&
      policy.effect === effect &&
      (scopes === undefined || scopes.includes(policy.scope)),
  );
}

export function evaluateToolPermissions(
  input: PermissionEvaluationInput,
): ToolAuthorizationDecision {
  if (input.requiredPermissions.length === 0)
    return Object.freeze({ allowed: false, code: "NO_DECLARED_PERMISSION" });

  for (const permission of new Set(input.requiredPermissions)) {
    if (hasPolicy(input.policies, permission, "deny"))
      return Object.freeze({ allowed: false, code: "EXPLICIT_DENY" });
    if (!input.declaredToolPermissions.includes(permission))
      return Object.freeze({ allowed: false, code: "TOOL_POLICY_MISMATCH" });
    if (!input.assignedToolPermissions.includes(permission))
      return Object.freeze({ allowed: false, code: "TOOL_NOT_ASSIGNED" });
    if (!hasPolicy(input.policies, permission, "allow", ["platform"]))
      return Object.freeze({ allowed: false, code: "PLATFORM_DENY_DEFAULT" });
    if (!hasPolicy(input.policies, permission, "allow", ["domain", "worker"]))
      return Object.freeze({ allowed: false, code: "PRINCIPAL_DENY_DEFAULT" });

    const taskPolicies = input.policies.filter(
      (policy) => policy.scope === "task" && policy.permission === permission,
    );
    if (
      taskPolicies.length > 0 &&
      !taskPolicies.some((policy) => policy.effect === "allow")
    )
      return Object.freeze({ allowed: false, code: "TASK_DENIED" });
  }
  return Object.freeze({ allowed: true, code: "ALLOWED" });
}
