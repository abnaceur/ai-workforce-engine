import type { ReadinessCheck, ReadinessFacts } from "./contracts.js";

export function evaluateWorkerReadiness(
  facts: ReadinessFacts,
): readonly ReadinessCheck[] {
  const check = (
    name: ReadinessCheck["name"],
    passed: boolean,
    success: string,
    failure: string,
  ): ReadinessCheck =>
    Object.freeze({
      name,
      status: passed ? "passed" : "failed",
      message: passed ? success : failure,
    });
  return Object.freeze([
    check(
      "identity",
      facts.identityValid,
      "Identity, role, and job definition are complete",
      "Identity, role, and job definition are required",
    ),
    check(
      "domain",
      facts.domainActive,
      "Assigned domain is active",
      "Assigned domain is unavailable",
    ),
    check(
      "avatar",
      facts.avatarAvailable,
      "Avatar reference is available or intentionally omitted",
      "Configured avatar is unavailable",
    ),
    check(
      "runtime",
      facts.runtimeConfigured,
      "Runtime profile is configured",
      "Runtime profile is not configured",
    ),
    check(
      "skills",
      facts.skillCount > 0,
      `${facts.skillCount} skill assignment(s) are ready`,
      "At least one skill must be assigned",
    ),
    check(
      "tools",
      facts.toolCount > 0,
      `${facts.toolCount} tool assignment(s) are ready`,
      "At least one tool must be assigned",
    ),
    check(
      "permissions",
      facts.permissionsValid,
      "Tool permissions have worker and platform authority",
      "Tool permissions are missing authority or exceed declarations",
    ),
    check(
      "workstation",
      facts.workstationReady,
      "Dedicated workstation is ready",
      "A matching ready or running workstation is required",
    ),
  ]);
}
