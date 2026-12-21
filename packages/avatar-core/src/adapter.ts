import type {
  AvatarEmotion,
  AvatarExpression,
  AvatarGesture,
  AvatarManifest,
  AvatarState,
  AvatarValidationResult,
  CameraMode,
  LookTarget,
  Viseme,
} from "@1122/avatar-protocol";

export interface AvatarAdapterCallbacks {
  onGestureComplete(gesture: AvatarGesture): void;
  onError(error: Error): void;
  onFrame?(fps: number): void;
}

export interface AvatarAdapter {
  mount(container: HTMLElement, callbacks: AvatarAdapterCallbacks): void;
  load(manifest: AvatarManifest): Promise<AvatarValidationResult>;
  unload(): void;
  destroy(): void;
  setState(state: AvatarState, previous: AvatarState): void;
  setEmotion(emotion: AvatarEmotion): void;
  setExpression(expression: AvatarExpression): void;
  playGesture(gesture: AvatarGesture): void;
  lookAt(target: LookTarget): void;
  setViseme(viseme: Viseme, weight: number): void;
  setCameraMode(mode: CameraMode): void;
  zoomCamera?(amount: number): void;
  resetCameraInteraction?(): void;
  enter(): void;
  exit(): void;
  getCanvas?(): HTMLCanvasElement | undefined;
}

export type ManifestResolver = (id: string) => Promise<AvatarManifest>;
