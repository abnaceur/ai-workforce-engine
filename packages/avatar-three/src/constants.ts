import type { AvatarEmotion, CameraMode } from "@1122/avatar-protocol";

export const REQUIRED_BONES = [
  "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
  "RightShoulder", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot",
] as const;

export const REQUIRED_FACE = [
  "eyesBlinkLeft", "eyesBlinkRight", "jawOpen", "mouthSmileLeft", "mouthSmileRight",
  "mouthFrownLeft", "mouthFrownRight", "browInnerUp", "browDownLeft", "browDownRight",
  "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight",
  "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight",
] as const;

export const REQUIRED_VISEMES = ["sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "ih", "oh", "ou"] as const;

export const CAMERA_PRESETS: Record<CameraMode, { position: [number, number, number]; target: [number, number, number] }> = {
  portrait: { position: [0, 1.58, 1.05], target: [0, 1.58, 0] },
  "half-body": { position: [0, 1.28, 2.4], target: [0, 1.25, 0] },
  "full-body": { position: [0, 0.9, 4.25], target: [0, 0.9, 0] },
  meeting: { position: [0.28, 1.2, 2.85], target: [0, 1.16, 0] },
};

export const EMOTION_MORPHS: Record<AvatarEmotion, Record<string, number>> = {
  neutral: {},
  friendly: { mouthSmileLeft: 0.28, mouthSmileRight: 0.28, browInnerUp: 0.08 },
  happy: { mouthSmileLeft: 0.72, mouthSmileRight: 0.72, browInnerUp: 0.16 },
  confident: { mouthSmileLeft: 0.25, mouthSmileRight: 0.25, browDownLeft: 0.08, browDownRight: 0.08 },
  concerned: { mouthFrownLeft: 0.28, mouthFrownRight: 0.28, browInnerUp: 0.32 },
  serious: { browDownLeft: 0.24, browDownRight: 0.24 },
  confused: { browInnerUp: 0.4, browDownLeft: 0.16, mouthFrownLeft: 0.15, mouthFrownRight: 0.15 },
  excited: { mouthSmileLeft: 0.82, mouthSmileRight: 0.82, browInnerUp: 0.35, jawOpen: 0.08 },
};
