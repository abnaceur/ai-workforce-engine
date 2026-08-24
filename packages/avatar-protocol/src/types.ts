export const AVATAR_STATES = [
  "offline",
  "loading",
  "entering",
  "idle",
  "listening",
  "thinking",
  "speaking",
  "presenting",
  "walking",
  "sitting",
  "exiting",
] as const;

export const AVATAR_EMOTIONS = [
  "neutral",
  "friendly",
  "happy",
  "confident",
  "concerned",
  "serious",
  "confused",
  "excited",
] as const;

export const AVATAR_EXPRESSIONS = [
  "neutral",
  "focused",
  "positive",
  "concerned",
  "listening",
  "thinking",
] as const;

export const AVATAR_GESTURES = [
  "idle",
  "listen",
  "think",
  "speak",
  "explain",
  "present",
  "agree",
  "disagree",
  "success",
  "walk",
  "sit",
] as const;

export const VISEMES = [
  "sil",
  "PP",
  "FF",
  "TH",
  "DD",
  "kk",
  "CH",
  "SS",
  "nn",
  "RR",
  "aa",
  "E",
  "ih",
  "oh",
  "ou",
] as const;

export const CAMERA_MODES = [
  "portrait",
  "half-body",
  "full-body",
  "meeting",
] as const;

export const HUMANOID_BONES = [
  "root",
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
] as const;

export type AvatarState = (typeof AVATAR_STATES)[number];
export type AvatarEmotion = (typeof AVATAR_EMOTIONS)[number];
export type AvatarExpression = (typeof AVATAR_EXPRESSIONS)[number];
export type AvatarGesture = (typeof AVATAR_GESTURES)[number];
export type Viseme = (typeof VISEMES)[number];

export interface VisemeCue {
  readonly viseme: Viseme;
  readonly startMs: number;
  readonly endMs: number;
  readonly weight?: number;
}
export type CameraMode = (typeof CAMERA_MODES)[number];
export type HumanoidBoneName = (typeof HUMANOID_BONES)[number];
export type CompatibilityLevel = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";

export interface VectorTarget {
  x: number;
  y: number;
  z: number;
}
export type LookTarget =
  | "camera"
  | "left"
  | "right"
  | "screen"
  | "user"
  | string
  | VectorTarget;

export interface WorkerDefinition {
  id: string;
  name: string;
  role: string;
  avatar: { id: string; model?: string; outfit?: string };
}

export type AssetLicense =
  | "CC0-1.0"
  | "CC-BY-4.0"
  | "MIT"
  | "Apache-2.0"
  | "BSD-2-Clause"
  | "BSD-3-Clause";

export interface AvatarOutfit {
  id: string;
  name: string;
  model: string;
  license: AssetLicense;
  enabled: boolean;
}

export interface AvatarOutfitDefinition extends AvatarOutfit {
  characterModel: string;
  type: string;
  source: string;
  active: boolean;
}

export interface ThirdPartyAssetMetadata {
  name: string;
  author?: string;
  source: string;
  sourceRepository?: string;
  originalFile: string;
  license: AssetLicense;
  licenseUrl: string;
  commercialUse: boolean;
  modificationAllowed: boolean;
  redistributionAllowed: boolean;
  downloadedAt: string;
  modified: boolean;
  modifications?: string[];
  sha256?: string;
}

export interface AvatarOutfitManifest {
  schemaVersion: "1.0";
  default?: string;
  outfits: Record<string, AvatarOutfitDefinition>;
}

export interface AvatarCapabilities {
  body: boolean;
  humanoidRig: boolean;
  animations: boolean;
  gestures: boolean;
  headTracking: boolean;
  eyeTracking: boolean;
  facialExpressions: boolean;
  visemes: boolean;
  speech: boolean;
}

export type AnimationSemantic = AvatarState | AvatarGesture;

export interface AvatarManifest {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  workerRole: string;
  source: { provider: string; asset: string; license: string; urls?: string[] };
  model: { path: string; rig: "1122-humanoid-v1" };
  skeleton: {
    adapter: "quaternius" | "1122";
    boneMap: Record<HumanoidBoneName, string>;
  };
  animations: {
    crossfadeMs: number;
    clipMap: Partial<Record<AnimationSemantic, string>>;
    additiveGestures?: AvatarGesture[];
  };
  capabilities: AvatarCapabilities;
  clothing?: {
    profile: string;
    canonicalArmature: string;
    restPose: string;
    singleArmature: boolean;
    slots: string[];
  };
  defaultOutfit?: string;
  appearance?: { adapter: "native" | "mounir-v0-professional" };
  thumbnail?: string;
  defaultState: AvatarState;
  camera: { defaultDistance: number; defaultMode: CameraMode };
  development?: { proceduralFallback?: boolean };
}

export interface AvatarCommandPayload {
  state?: AvatarState;
  emotion?: AvatarEmotion;
  expression?: AvatarExpression;
  gesture?: AvatarGesture;
  lookAt?: LookTarget;
  camera?: CameraMode;
}

export interface AvatarCommand {
  type: "avatar.command";
  avatarId: string;
  command: AvatarCommandPayload;
}
