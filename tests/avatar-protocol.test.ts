import { describe, expect, it } from "vitest";
import {
  ManifestValidationError,
  parseAvatarManifest,
  parseThirdPartyAssetMetadata,
} from "@1122/avatar-protocol";

const boneMap = {
  root: "root",
  hips: "pelvis",
  spine: "spine_01",
  chest: "spine_03",
  neck: "neck_01",
  head: "Head",
  leftShoulder: "clavicle_l",
  leftUpperArm: "upperarm_l",
  leftLowerArm: "lowerarm_l",
  leftHand: "hand_l",
  rightShoulder: "clavicle_r",
  rightUpperArm: "upperarm_r",
  rightLowerArm: "lowerarm_r",
  rightHand: "hand_r",
  leftUpperLeg: "thigh_l",
  leftLowerLeg: "calf_l",
  leftFoot: "foot_l",
  rightUpperLeg: "thigh_r",
  rightLowerLeg: "calf_r",
  rightFoot: "foot_r",
};

const validManifest = {
  schemaVersion: "1.0",
  id: "mounir",
  name: "Mounir",
  version: "0.1",
  workerRole: "digital-marketing",
  source: {
    provider: "Quaternius",
    asset: "Universal Base Characters",
    license: "CC0-1.0",
  },
  model: {
    path: "/avatars/mounir/production/mounir-v0.glb",
    rig: "1122-humanoid-v1",
  },
  skeleton: { adapter: "quaternius", boneMap },
  animations: { crossfadeMs: 300, clipMap: { idle: "Idle_Loop" } },
  capabilities: {
    body: true,
    humanoidRig: true,
    animations: true,
    gestures: true,
    headTracking: true,
    eyeTracking: false,
    facialExpressions: false,
    visemes: false,
    speech: false,
  },
  defaultState: "idle",
  camera: { defaultDistance: 3.75, defaultMode: "full-body" },
};

describe("parseAvatarManifest", () => {
  it("accepts the normalized 1122 manifest", () => {
    expect(parseAvatarManifest(validManifest).id).toBe("mounir");
  });

  it("reports all relevant manifest issues", () => {
    const invalid = {
      ...validManifest,
      schemaVersion: "2.0",
      defaultState: "dancing",
    };
    expect(() => parseAvatarManifest(invalid)).toThrow(ManifestValidationError);
    try {
      parseAvatarManifest(invalid);
    } catch (error) {
      expect((error as ManifestValidationError).issues).toEqual([
        "schemaVersion must be 1.0",
        "defaultState is invalid",
      ]);
    }
  });
});

describe("parseThirdPartyAssetMetadata", () => {
  const valid = {
    name: "toigo_male_suit_3",
    author: "MargaretToigo",
    source:
      "https://static.makehumancommunity.org/assets/assetpacks/suits01.html",
    originalFile: "../source/original-suit/suit3.obj",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    commercialUse: true,
    modificationAllowed: true,
    redistributionAllowed: true,
    downloadedAt: "2026-08-15",
    modified: true,
    modifications: ["fit existing vertices"],
  };

  it("accepts a fully reusable CC0 asset record", () => {
    expect(parseThirdPartyAssetMetadata(valid).license).toBe("CC0-1.0");
  });

  it("rejects unknown, non-commercial, and non-redistributable assets", () => {
    for (const metadata of [
      { ...valid, license: "unknown" },
      { ...valid, commercialUse: false },
      { ...valid, redistributionAllowed: false },
    ])
      expect(() => parseThirdPartyAssetMetadata(metadata)).toThrow(
        ManifestValidationError,
      );
  });
});
