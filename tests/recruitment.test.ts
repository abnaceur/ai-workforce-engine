import { describe, expect, it } from "vitest";
import {
  READINESS_CHECK_NAMES,
  evaluateWorkerReadiness,
} from "@1122/recruitment";

describe("worker recruitment readiness", () => {
  it("passes only a fully operational recruitment candidate", () => {
    const checks = evaluateWorkerReadiness({
      identityValid: true,
      domainActive: true,
      avatarAvailable: true,
      runtimeConfigured: true,
      skillCount: 2,
      toolCount: 3,
      permissionsValid: true,
      workstationReady: true,
    });

    expect(checks.map(({ name }) => name)).toEqual(READINESS_CHECK_NAMES);
    expect(checks.every(({ status }) => status === "passed")).toBe(true);
    expect(Object.isFrozen(checks)).toBe(true);
  });

  it("reports every independent readiness failure", () => {
    const checks = evaluateWorkerReadiness({
      identityValid: false,
      domainActive: false,
      avatarAvailable: false,
      runtimeConfigured: false,
      skillCount: 0,
      toolCount: 0,
      permissionsValid: false,
      workstationReady: false,
    });

    expect(checks).toHaveLength(8);
    expect(checks.every(({ status }) => status === "failed")).toBe(true);
    expect(checks.map(({ message }) => message)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/job definition/),
        expect.stringMatching(/Runtime profile/),
        expect.stringMatching(/workstation/),
      ]),
    );
  });
});
