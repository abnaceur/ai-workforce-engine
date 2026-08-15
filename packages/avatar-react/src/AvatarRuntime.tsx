import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { AvatarController, HttpAvatarRegistry, type AvatarControllerApi } from "@1122/avatar-core";
import type { AvatarEvent, WorkerDefinition } from "@1122/avatar-protocol";
import { ThreeAvatarAdapter } from "@1122/avatar-three";

export interface AvatarRuntimeProps {
  worker: WorkerDefinition;
  outfit?: string;
  registryBaseUrl?: string;
  className?: string;
  onReady?: (controller: AvatarControllerApi) => void;
  onEvent?: (event: AvatarEvent) => void;
  onFps?: (fps: number) => void;
}

export const AvatarRuntime = forwardRef<AvatarControllerApi | null, AvatarRuntimeProps>(function AvatarRuntime(
  { worker, outfit, registryBaseUrl = "/avatars", className, onReady, onEvent, onFps },
  forwardedRef,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AvatarController | null>(null);
  const callbacksRef = useRef({ onReady, onEvent, onFps });
  callbacksRef.current = { onReady, onEvent, onFps };
  const publicApi = useMemo<AvatarControllerApi>(() => ({
    load: (id) => controllerRef.current?.load(id) ?? Promise.reject(new Error("Avatar runtime is not mounted")),
    unload: () => controllerRef.current?.unload(),
    setState: (state) => controllerRef.current?.setState(state),
    setEmotion: (emotion) => controllerRef.current?.setEmotion(emotion),
    playGesture: (gesture) => controllerRef.current?.playGesture(gesture),
    lookAt: (target) => controllerRef.current?.lookAt(target),
    setViseme: (viseme, weight) => controllerRef.current?.setViseme(viseme, weight),
    setCamera: (mode) => controllerRef.current?.setCamera(mode),
    setCameraMode: (mode) => controllerRef.current?.setCameraMode(mode),
    reset: () => controllerRef.current?.reset(),
    execute: (command) => controllerRef.current?.execute(command),
    enter: () => controllerRef.current?.enter(),
    exit: () => controllerRef.current?.exit(),
    on: (name, listener) => controllerRef.current?.on(name, listener) ?? (() => undefined),
  }), []);
  useImperativeHandle(forwardedRef, () => publicApi, [publicApi]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const registry = new HttpAvatarRegistry(registryBaseUrl);
    const controller = new AvatarController(
      new ThreeAvatarAdapter(),
      (id) => registry.get(id, outfit ?? worker.avatar.outfit),
      host,
      (fps) => callbacksRef.current.onFps?.(fps),
    );
    controllerRef.current = controller;
    const eventNames = ["loaded", "unloaded", "stateChanged", "gestureStarted", "gestureCompleted", "error"] as const;
    const unsubscribe = eventNames.map((name) => controller.on(name, (event) => callbacksRef.current.onEvent?.(event)));
    void controller.load(worker.avatar.id).then(() => callbacksRef.current.onReady?.(controller)).catch(() => undefined);
    return () => {
      unsubscribe.forEach((off) => off());
      controller.destroy();
      controllerRef.current = null;
    };
  }, [outfit, registryBaseUrl, worker.avatar.id, worker.avatar.outfit]);

  return <div ref={hostRef} className={className} role="img" aria-label={`${worker.name}, ${worker.role}, 3D avatar`} />;
});
