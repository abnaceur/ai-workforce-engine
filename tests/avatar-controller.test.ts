import { describe, expect, it, vi } from "vitest";
import {
  AvatarController,
  type AvatarAdapter,
  type AvatarAdapterCallbacks,
} from "@1122/avatar-core";
import type {
  AvatarManifest,
  AvatarValidationResult,
} from "@1122/avatar-protocol";

const manifest: AvatarManifest = {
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
  skeleton: {
    adapter: "quaternius",
    boneMap: {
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
    },
  },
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
const validation: AvatarValidationResult = {
  valid: true,
  compatibilityLevel: "L1",
  model: { valid: true, format: "GLB" },
  mesh: { valid: true, skinnedMeshCount: 1 },
  skeleton: { valid: true, missing: [] },
  head: { valid: true },
  hands: { valid: true },
  feet: { valid: true },
  animations: { valid: true, count: 1, names: ["Idle_Loop"] },
  face: { available: false, missing: [] },
  visemes: { available: false, missing: [] },
  capabilities: manifest.capabilities,
  warnings: [],
};

class FakeAdapter implements AvatarAdapter {
  callbacks?: AvatarAdapterCallbacks;
  mount = vi.fn(
    (_container: HTMLElement, callbacks: AvatarAdapterCallbacks) => {
      this.callbacks = callbacks;
    },
  );
  load = vi.fn(async () => validation);
  unload = vi.fn();
  destroy = vi.fn();
  setState = vi.fn();
  setEmotion = vi.fn();
  setExpression = vi.fn();
  playGesture = vi.fn();
  lookAt = vi.fn();
  setViseme = vi.fn();
  setCameraMode = vi.fn();
  enter = vi.fn();
  exit = vi.fn();
}

describe("AvatarController", () => {
  it("loads, enters, executes protocol commands, and emits typed events", async () => {
    const adapter = new FakeAdapter();
    const controller = new AvatarController(
      adapter,
      async () => manifest,
      {} as HTMLElement,
    );
    const states: string[] = [];
    controller.on("stateChanged", (event) =>
      states.push(`${event.from}:${event.to}`),
    );
    await controller.load("mounir");
    expect(adapter.load).toHaveBeenCalledWith(manifest);
    expect(states).toEqual([
      "offline:loading",
      "loading:entering",
      "entering:idle",
    ]);

    controller.execute({
      type: "avatar.command",
      avatarId: "mounir",
      command: {
        state: "speaking",
        emotion: "confident",
        expression: "positive",
        gesture: "explain",
        lookAt: "user",
      },
    });
    expect(adapter.setState).toHaveBeenLastCalledWith("speaking", "idle");
    expect(adapter.setEmotion).toHaveBeenCalledWith("confident");
    expect(adapter.setExpression).toHaveBeenCalledWith("positive");
    expect(adapter.playGesture).toHaveBeenCalledWith("explain");
    expect(adapter.lookAt).toHaveBeenCalledWith("user");
  });

  it("clamps viseme weights and ignores commands for another avatar", async () => {
    const adapter = new FakeAdapter();
    const controller = new AvatarController(
      adapter,
      async () => manifest,
      {} as HTMLElement,
    );
    await controller.load("mounir");
    controller.setViseme("PP", 3);
    expect(adapter.setViseme).toHaveBeenCalledWith("PP", 1);
    const lipSync = controller.startLipSync({
      visemes: [{ viseme: "aa", startMs: 0, endMs: 200 }],
    });
    lipSync.update(100);
    expect(adapter.setViseme).toHaveBeenCalledWith("aa", 1);
    controller.stopLipSync();
    expect(lipSync.active).toBe(false);
    controller.execute({
      type: "avatar.command",
      avatarId: "adam",
      command: { state: "thinking" },
    });
    expect(adapter.setState).not.toHaveBeenCalledWith(
      "thinking",
      expect.anything(),
    );
  });
});
