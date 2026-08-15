import {
  DEFAULT_WORKER_WORKSTATION_PROFILE,
  DEFAULT_WORKSTATION_SECURITY_POLICY,
  MOUNIR_WORKSTATION_PROFILE,
  WORKSTATION_CAPABILITIES,
  WORKSTATION_CONTRACT_VERSION,
  WORKSTATION_IMAGE,
  WORKSTATION_MEDIA_DIRECTORIES,
  WORKSTATION_STANDARD_DIRECTORIES,
  WORKSTATION_USER,
  WORKSTATION_WORKSPACE,
  WorkstationProfileValidationError,
  createWorkstationProfile,
} from "@1122/workstation-client";
import { describe, expect, it } from "vitest";

describe("dedicated workstation profile", () => {
  it("defines the versioned non-root worker image contract", () => {
    expect(DEFAULT_WORKER_WORKSTATION_PROFILE).toEqual({
      id: "worker-default-v1",
      contractVersion: WORKSTATION_CONTRACT_VERSION,
      image: WORKSTATION_IMAGE,
      user: {
        name: "worker",
        uid: 1122,
        gid: 1122,
        home: "/home/worker",
      },
      workspace: WORKSTATION_WORKSPACE,
      persistentVolumeTarget: WORKSTATION_WORKSPACE,
      capabilities: WORKSTATION_CAPABILITIES,
      approvedTools: [
        "filesystem",
        "terminal",
        "git",
        "browser",
        "ffmpeg",
        "codex",
      ],
      workspaceDirectories: WORKSTATION_STANDARD_DIRECTORIES,
    });
    expect(Object.isFrozen(DEFAULT_WORKER_WORKSTATION_PROFILE)).toBe(true);
    expect(Object.isFrozen(DEFAULT_WORKER_WORKSTATION_PROFILE.capabilities)).toBe(
      true,
    );
    expect(
      Object.isFrozen(DEFAULT_WORKER_WORKSTATION_PROFILE.workspaceDirectories),
    ).toBe(true);
    expect(Object.isFrozen(WORKSTATION_USER)).toBe(true);
    expect(DEFAULT_WORKSTATION_SECURITY_POLICY).toEqual({
      version: 1,
      readOnlyRootFilesystem: true,
      networkMode: "none",
      ipcMode: "private",
      dropCapabilities: ["ALL"],
      noNewPrivileges: true,
      tmpfsBytes: 67_108_864,
      sharedMemoryBytes: 67_108_864,
    });
    expect(Object.isFrozen(DEFAULT_WORKSTATION_SECURITY_POLICY)).toBe(true);
  });

  it("keeps media directories profile-driven instead of coupling them to every worker", () => {
    expect(DEFAULT_WORKER_WORKSTATION_PROFILE.workspaceDirectories).toEqual(
      WORKSTATION_STANDARD_DIRECTORIES,
    );
    expect(MOUNIR_WORKSTATION_PROFILE.workspaceDirectories).toEqual([
      ...WORKSTATION_STANDARD_DIRECTORIES,
      ...WORKSTATION_MEDIA_DIRECTORIES,
    ]);
  });

  it("allows a least-capability profile with an explicit immutable image reference", () => {
    const profile = createWorkstationProfile({
      id: "research-readonly-v1",
      image:
        "registry.example/1122/workstation@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      capabilities: ["filesystem", "browser"],
      approvedTools: ["filesystem.read", "browser.navigate"],
    });
    expect(profile).toMatchObject({
      id: "research-readonly-v1",
      capabilities: ["filesystem", "browser"],
    });
  });

  it("rejects mutable images, malformed identifiers, duplicate capabilities, and invalid tools", () => {
    expect(() =>
      createWorkstationProfile({
        id: "profile",
        image: "1122/workstation:latest",
        capabilities: ["filesystem"],
        approvedTools: [],
      }),
    ).toThrowError(WorkstationProfileValidationError);
    expect(() =>
      createWorkstationProfile({
        id: "Not Valid",
        image: "1122/workstation:1.0.0",
        capabilities: ["filesystem"],
        approvedTools: [],
      }),
    ).toThrowError(WorkstationProfileValidationError);
    expect(() =>
      createWorkstationProfile({
        id: "profile",
        image: "1122/workstation:1.0.0",
        capabilities: ["filesystem", "filesystem"],
        approvedTools: [],
      }),
    ).toThrowError(WorkstationProfileValidationError);
    expect(() =>
      createWorkstationProfile({
        id: "profile",
        image: "1122/workstation:1.0.0",
        capabilities: ["terminal"],
        approvedTools: ["shell.execute", "shell.execute"],
      }),
    ).toThrowError(WorkstationProfileValidationError);
    expect(() =>
      createWorkstationProfile({
        id: "profile",
        image: "1122/workstation:1.0.0",
        capabilities: ["terminal"],
        approvedTools: ["../../host"],
      }),
    ).toThrowError(WorkstationProfileValidationError);
    expect(() =>
      createWorkstationProfile({
        id: "profile",
        image: "1122/workstation:1.0.0",
        capabilities: ["filesystem"],
        approvedTools: [],
        workspaceDirectories: ["inbox", "current", "output"],
      }),
    ).toThrowError(WorkstationProfileValidationError);
  });
});
