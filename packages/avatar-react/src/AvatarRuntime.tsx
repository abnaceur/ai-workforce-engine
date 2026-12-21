import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import {
  AvatarController,
  AvatarRuntimeBridge,
  bindAvatarRuntimeBridge,
  HttpAvatarRegistry,
  type AvatarControllerApi,
  type AvatarEventSource,
} from "@1122/avatar-core";
import type {
  AvatarCommand,
  AvatarEvent,
  WorkerDefinition,
} from "@1122/avatar-protocol";
import { ThreeAvatarAdapter } from "@1122/avatar-three";
import type { AvatarEnvironmentId } from "@1122/avatar-three";

export interface AvatarRuntimeProps {
  worker: WorkerDefinition;
  outfit?: string;
  registryBaseUrl?: string;
  className?: string;
  eventSource?: AvatarEventSource;
  onReady?: (controller: AvatarControllerApi) => void;
  onEvent?: (event: AvatarEvent) => void;
  onFps?: (fps: number) => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  environment?: AvatarEnvironmentId;
  interactiveCamera?: boolean;
}

export const AvatarRuntime = forwardRef<
  AvatarControllerApi | null,
  AvatarRuntimeProps
>(function AvatarRuntime(
  {
    worker,
    outfit,
    registryBaseUrl = "/avatars",
    className,
    eventSource,
    onReady,
    onEvent,
    onFps,
    onCanvasReady,
    environment = "studio",
    interactiveCamera = false,
  },
  forwardedRef,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AvatarController | null>(null);
  const callbacksRef = useRef({ onReady, onEvent, onFps, onCanvasReady });
  callbacksRef.current = { onReady, onEvent, onFps, onCanvasReady };
  const publicApi = useMemo<AvatarControllerApi>(
    () => ({
      load: (id) =>
        controllerRef.current?.load(id) ??
        Promise.reject(new Error("Avatar runtime is not mounted")),
      unload: () => controllerRef.current?.unload(),
      setState: (state) => controllerRef.current?.setState(state),
      setEmotion: (emotion) => controllerRef.current?.setEmotion(emotion),
      setExpression: (expression) =>
        controllerRef.current?.setExpression(expression),
      playGesture: (gesture) => controllerRef.current?.playGesture(gesture),
      lookAt: (target) => controllerRef.current?.lookAt(target),
      setViseme: (viseme, weight) =>
        controllerRef.current?.setViseme(viseme, weight),
      startLipSync: (input) => {
        if (!controllerRef.current)
          throw new Error("Avatar runtime is not mounted");
        return controllerRef.current.startLipSync(input);
      },
      stopLipSync: () => controllerRef.current?.stopLipSync(),
      setCamera: (mode) => controllerRef.current?.setCamera(mode),
      setCameraMode: (mode) => controllerRef.current?.setCameraMode(mode),
      zoomCamera: (amount) => controllerRef.current?.zoomCamera(amount),
      resetCameraInteraction: () =>
        controllerRef.current?.resetCameraInteraction(),
      reset: () => controllerRef.current?.reset(),
      execute: (command) => controllerRef.current?.execute(command),
      enter: () => controllerRef.current?.enter(),
      exit: () => controllerRef.current?.exit(),
      on: (name, listener) =>
        controllerRef.current?.on(name, listener) ?? (() => undefined),
    }),
    [],
  );
  useImperativeHandle(forwardedRef, () => publicApi, [publicApi]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const registry = new HttpAvatarRegistry(registryBaseUrl);
    const adapter = new ThreeAvatarAdapter({ environment, interactiveCamera });
    const controller = new AvatarController(
      adapter,
      (id) => registry.get(id, outfit ?? worker.avatar.outfit),
      host,
      (fps) => callbacksRef.current.onFps?.(fps),
    );
    controllerRef.current = controller;
    let ready = false;
    let disposed = false;
    const pending: AvatarCommand[] = [];
    const bridge = new AvatarRuntimeBridge(worker.id, worker.avatar.id, {
      dispatch: (command) => {
        if (ready) controller.execute(command);
        else {
          pending.push(command);
          if (pending.length > 100) pending.shift();
        }
      },
    });
    const unsubscribeBridge = eventSource
      ? bindAvatarRuntimeBridge(eventSource, bridge)
      : () => undefined;
    const eventNames = [
      "loaded",
      "unloaded",
      "stateChanged",
      "gestureStarted",
      "gestureCompleted",
      "error",
    ] as const;
    const unsubscribe = eventNames.map((name) =>
      controller.on(name, (event) => callbacksRef.current.onEvent?.(event)),
    );
    void controller
      .load(worker.avatar.id)
      .then(() => {
        if (disposed) return;
        ready = true;
        callbacksRef.current.onCanvasReady?.(adapter.getCanvas() ?? null);
        pending.splice(0).forEach((command) => controller.execute(command));
        callbacksRef.current.onReady?.(controller);
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unsubscribeBridge();
      unsubscribe.forEach((off) => off());
      controller.destroy();
      callbacksRef.current.onCanvasReady?.(null);
      controllerRef.current = null;
    };
  }, [
    eventSource,
    environment,
    interactiveCamera,
    outfit,
    registryBaseUrl,
    worker.avatar.id,
    worker.avatar.outfit,
    worker.id,
  ]);

  return (
    <div
      ref={hostRef}
      className={className}
      role="img"
      aria-label={`${worker.name}, ${worker.role}, 3D avatar`}
    />
  );
});
