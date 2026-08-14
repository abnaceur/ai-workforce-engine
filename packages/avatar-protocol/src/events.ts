import type { AvatarCapabilities, AvatarGesture, AvatarState, CompatibilityLevel } from "./types.js";

interface EventBase { avatarId: string; timestamp: number }

export interface AvatarValidationResult {
  valid: boolean;
  compatibilityLevel: CompatibilityLevel;
  model: { valid: boolean; format: "GLB" | "glTF" | "unknown" };
  mesh: { valid: boolean; skinnedMeshCount: number };
  skeleton: { valid: boolean; missing: string[] };
  head: { valid: boolean };
  hands: { valid: boolean };
  feet: { valid: boolean };
  animations: { valid: boolean; count: number; names: string[] };
  face: { available: boolean; missing: string[] };
  visemes: { available: boolean; missing: string[] };
  capabilities: AvatarCapabilities;
  warnings: string[];
}

export interface AvatarEventMap {
  loaded: EventBase & { type: "avatar.loaded"; validation: AvatarValidationResult };
  unloaded: EventBase & { type: "avatar.unloaded" };
  stateChanged: EventBase & { type: "avatar.state.changed"; from: AvatarState; to: AvatarState };
  gestureStarted: EventBase & { type: "avatar.gesture.started"; gesture: AvatarGesture };
  gestureCompleted: EventBase & { type: "avatar.gesture.completed"; gesture: AvatarGesture };
  error: EventBase & { type: "avatar.error"; code: string; message: string };
}

export type AvatarEventName = keyof AvatarEventMap;
export type AvatarEvent = AvatarEventMap[AvatarEventName];
