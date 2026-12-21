import type {
  AvatarCommand,
  AvatarEmotion,
  AvatarExpression,
  AvatarEventMap,
  AvatarEventName,
  AvatarGesture,
  AvatarState,
  CameraMode,
  LookTarget,
  Viseme,
} from "@1122/avatar-protocol";
import type { AvatarAdapter, ManifestResolver } from "./adapter.js";
import {
  AvatarLipSync,
  type AvatarLipSyncSession,
  type LipSyncInput,
} from "./lip-sync.js";
import { AvatarStateMachine } from "./state-machine.js";

type Listener<K extends AvatarEventName> = (event: AvatarEventMap[K]) => void;

export interface AvatarControllerApi {
  load(id: string): Promise<void>;
  unload(): void;
  setState(state: AvatarState): void;
  setEmotion(emotion: AvatarEmotion): void;
  setExpression(expression: AvatarExpression): void;
  playGesture(gesture: AvatarGesture): void;
  lookAt(target: LookTarget): void;
  setViseme(viseme: Viseme, weight: number): void;
  startLipSync(input?: LipSyncInput): AvatarLipSyncSession;
  stopLipSync(): void;
  setCamera(mode: CameraMode): void;
  setCameraMode(mode: CameraMode): void;
  zoomCamera(amount: number): void;
  resetCameraInteraction(): void;
  reset(): void;
  execute(command: AvatarCommand): void;
  enter(): void;
  exit(): void;
  on<K extends AvatarEventName>(name: K, listener: Listener<K>): () => void;
}

export class AvatarController implements AvatarControllerApi {
  #avatarId = "unloaded";
  #machine = new AvatarStateMachine();
  #listeners = new Map<AvatarEventName, Set<(event: never) => void>>();
  #lipSync?: AvatarLipSync;

  constructor(
    private readonly adapter: AvatarAdapter,
    private readonly resolveManifest: ManifestResolver,
    container: HTMLElement,
    onFrame?: (fps: number) => void,
  ) {
    adapter.mount(container, {
      onGestureComplete: (gesture) =>
        this.#emit("gestureCompleted", {
          type: "avatar.gesture.completed",
          avatarId: this.#avatarId,
          gesture,
          timestamp: Date.now(),
        }),
      onError: (error) => this.#error("adapter_error", error.message),
      onFrame,
    });
  }

  async load(id: string): Promise<void> {
    this.unload();
    this.#avatarId = id;
    try {
      this.setState("loading");
      const manifest = await this.resolveManifest(id);
      const validation = await this.adapter.load(manifest);
      this.#emit("loaded", {
        type: "avatar.loaded",
        avatarId: id,
        validation,
        timestamp: Date.now(),
      });
      this.enter();
      this.setState(manifest.defaultState);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#error("load_failed", message);
      throw error;
    }
  }

  unload(): void {
    this.stopLipSync();
    if (this.#avatarId !== "unloaded") {
      this.adapter.unload();
      this.#emit("unloaded", {
        type: "avatar.unloaded",
        avatarId: this.#avatarId,
        timestamp: Date.now(),
      });
    }
    this.#avatarId = "unloaded";
    this.#machine.reset();
  }

  destroy(): void {
    this.unload();
    this.adapter.destroy();
    this.#listeners.clear();
  }

  setState(state: AvatarState): void {
    const { from, to } = this.#machine.transition(state);
    if (from === to) return;
    this.adapter.setState(to, from);
    this.#emit("stateChanged", {
      type: "avatar.state.changed",
      avatarId: this.#avatarId,
      from,
      to,
      timestamp: Date.now(),
    });
  }

  setEmotion(emotion: AvatarEmotion): void {
    this.adapter.setEmotion(emotion);
  }

  setExpression(expression: AvatarExpression): void {
    this.adapter.setExpression(expression);
  }

  playGesture(gesture: AvatarGesture): void {
    this.adapter.playGesture(gesture);
    this.#emit("gestureStarted", {
      type: "avatar.gesture.started",
      avatarId: this.#avatarId,
      gesture,
      timestamp: Date.now(),
    });
  }

  lookAt(target: LookTarget): void {
    this.adapter.lookAt(target);
  }
  setViseme(viseme: Viseme, weight: number): void {
    this.adapter.setViseme(viseme, Math.max(0, Math.min(1, weight)));
  }
  startLipSync(input: LipSyncInput = {}): AvatarLipSyncSession {
    this.stopLipSync();
    const lipSync = new AvatarLipSync(this.adapter, input);
    this.#lipSync = lipSync;
    return lipSync;
  }
  stopLipSync(): void {
    this.#lipSync?.stop();
    this.#lipSync = undefined;
  }
  setCamera(mode: CameraMode): void {
    this.adapter.setCameraMode(mode);
  }
  setCameraMode(mode: CameraMode): void {
    this.adapter.setCameraMode(mode);
  }
  zoomCamera(amount: number): void {
    this.adapter.zoomCamera?.(amount);
  }
  resetCameraInteraction(): void {
    this.adapter.resetCameraInteraction?.();
  }
  reset(): void {
    this.setState("idle");
    this.lookAt("camera");
  }
  enter(): void {
    const { from, to } = this.#machine.transition("entering");
    this.adapter.enter();
    this.#emit("stateChanged", {
      type: "avatar.state.changed",
      avatarId: this.#avatarId,
      from,
      to,
      timestamp: Date.now(),
    });
  }
  exit(): void {
    this.adapter.exit();
    this.setState("offline");
  }

  execute(message: AvatarCommand): void {
    if (message.avatarId !== this.#avatarId) return;
    const command = message.command;
    if (command.state) this.setState(command.state);
    if (command.emotion) this.setEmotion(command.emotion);
    if (command.expression) this.setExpression(command.expression);
    if (command.gesture) this.playGesture(command.gesture);
    if (command.lookAt) this.lookAt(command.lookAt);
    if (command.camera) this.setCamera(command.camera);
  }

  on<K extends AvatarEventName>(name: K, listener: Listener<K>): () => void {
    const listeners = this.#listeners.get(name) ?? new Set();
    listeners.add(listener as (event: never) => void);
    this.#listeners.set(name, listeners);
    return () => listeners.delete(listener as (event: never) => void);
  }

  #emit<K extends AvatarEventName>(name: K, event: AvatarEventMap[K]): void {
    this.#listeners.get(name)?.forEach((listener) => listener(event as never));
  }

  #error(code: string, message: string): void {
    this.#emit("error", {
      type: "avatar.error",
      avatarId: this.#avatarId,
      code,
      message,
      timestamp: Date.now(),
    });
  }
}
