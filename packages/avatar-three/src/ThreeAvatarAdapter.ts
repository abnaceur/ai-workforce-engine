import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AvatarAdapter, AvatarAdapterCallbacks } from "@1122/avatar-core";
import { HUMANOID_BONES } from "@1122/avatar-protocol";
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
import {
  CAMERA_PRESETS,
  EMOTION_MORPHS,
  EXPRESSION_MORPHS,
  REQUIRED_FACE,
  REQUIRED_VISEMES,
} from "./constants.js";
import {
  createProceduralMounir,
  type ProceduralAvatar,
} from "./procedural-avatar.js";
import {
  createSkeletonAdapter,
  type HumanoidSkeleton,
} from "./SkeletonAdapter.js";
import {
  createWorkspace1122Environment,
  disposeEnvironment,
  environmentAnimationState,
  workspaceCameraPreset,
  type AvatarEnvironmentId,
} from "./workspace-environment.js";

type MorphMesh = THREE.Mesh & {
  morphTargetDictionary: Record<string, number>;
  morphTargetInfluences: number[];
};

const normalizeName = (name: string) =>
  name
    .replace(/^mixamorig[:_]?/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
const stateClipName = (value: string) =>
  normalizeName(
    value
      .replace(/\.[^.]+$/, "")
      .split("/")
      .pop() ?? value,
  );

const LIGHT_COMPLEXION_CACHE_KEY = "1122-light-complexion-v1";

function applyLightComplexion(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial) || !material.map)
    return;
  const name = normalizeName(material.name);
  if (!name.includes("body") && !name.includes("head")) return;
  // Male_Adult_16 already has the requested natural fair complexion. Keep the
  // authored skin tones intact instead of applying the legacy Mounir tint.
  if (name.includes("m019")) return;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
#ifdef USE_MAP
  // Preserve the suit, shirt, hair, eyes, and texture detail while moving only
  // warm skin pixels toward a lighter neutral complexion.
  float skinRed = smoothstep(0.018, 0.13, diffuseColor.r - diffuseColor.g);
  float skinWarm = smoothstep(0.008, 0.095, diffuseColor.g - diffuseColor.b);
  float skinValue = smoothstep(0.13, 0.48, diffuseColor.r);
  float skinMask = clamp(skinRed * skinWarm * skinValue, 0.0, 1.0);
  vec3 lightComplexion = vec3(0.78, 0.49, 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, lightComplexion, skinMask * 0.72);
#endif`,
    );
  };
  material.customProgramCacheKey = () => LIGHT_COMPLEXION_CACHE_KEY;
  material.needsUpdate = true;
}

export interface ThreeAvatarAdapterOptions {
  readonly environment?: AvatarEnvironmentId;
  readonly interactiveCamera?: boolean;
}

export class ThreeAvatarAdapter implements AvatarAdapter {
  #container?: HTMLElement;
  #callbacks?: AvatarAdapterCallbacks;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
  #renderer?: THREE.WebGLRenderer;
  #controls?: OrbitControls;
  #environmentRoot?: THREE.Group;
  #environment: AvatarEnvironmentId;
  #interactiveCamera: boolean;
  #cameraUserControlled = false;
  #cameraMode: CameraMode = "full-body";
  #timer = new THREE.Timer();
  #frameHandle = 0;
  #resizeObserver?: ResizeObserver;
  #root?: THREE.Object3D;
  #rootBasePosition = new THREE.Vector3();
  #mixer?: THREE.AnimationMixer;
  #clips = new Map<string, THREE.AnimationClip>();
  #assetWarnings: string[] = [];
  #currentAction?: THREE.AnimationAction;
  #gestureAction?: THREE.AnimationAction;
  #manifest?: AvatarManifest;
  #humanoid?: HumanoidSkeleton;
  #skinnedMeshCount = 0;
  #bones = new Map<string, THREE.Object3D>();
  #boneRest = new Map<string, THREE.Euler>();
  #morphMeshes: MorphMesh[] = [];
  #jawFallback?: THREE.Mesh;
  #jawFallbackScale?: THREE.Vector3;
  #eyebrows?: THREE.Object3D;
  #eyebrowsRestY = 0;
  #eyes?: THREE.Object3D;
  #eyesRestScaleY = 1;
  #procedural?: ProceduralAvatar;
  #state: AvatarState = "offline";
  #emotion: AvatarEmotion = "neutral";
  #expression: AvatarExpression = "neutral";
  #lookTarget = new THREE.Vector3(0, 1.55, 2);
  #trackCamera = true;
  #cameraTarget = new THREE.Vector3(0, 1.15, 0);
  #cameraGoal = new THREE.Vector3(...CAMERA_PRESETS["full-body"].position);
  #cameraTargetGoal = new THREE.Vector3(...CAMERA_PRESETS["full-body"].target);
  #visemes = new Map<Viseme, number>();
  #gesture?: {
    name: AvatarGesture;
    elapsed: number;
    duration: number;
    clipDriven: boolean;
  };
  #gazeYaw = 0;
  #gazePitch = 0;
  #gazeDrift = new THREE.Vector2();
  #gazeDriftGoal = new THREE.Vector2();
  #nextGazeShift = 0.8 + Math.random() * 1.4;
  #blinkElapsed = 0;
  #nextBlink = 2 + Math.random() * 2.5;
  #elapsed = 0;
  #fpsElapsed = 0;
  #fpsFrames = 0;
  #disposed = false;

  constructor(options: ThreeAvatarAdapterOptions = {}) {
    this.#environment = options.environment ?? "studio";
    this.#interactiveCamera = options.interactiveCamera ?? false;
    const preset =
      this.#environment === "workspace-1122"
        ? workspaceCameraPreset("meeting")
        : CAMERA_PRESETS["full-body"];
    this.#cameraGoal.set(...preset.position);
    this.#cameraTargetGoal.set(...preset.target);
  }

  getCanvas(): HTMLCanvasElement | undefined {
    return this.#renderer?.domElement;
  }

  #startCameraInteraction = (): void => {
    this.#cameraUserControlled = true;
  };

  mount(container: HTMLElement, callbacks: AvatarAdapterCallbacks): void {
    this.#container = container;
    this.#callbacks = callbacks;
    this.#disposed = false;
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.localClippingEnabled = this.#environment === "workspace-1122";
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);
    this.#renderer = renderer;

    if (this.#environment === "workspace-1122") {
      this.#scene.background = new THREE.Color(0x101316);
      this.#scene.fog = new THREE.Fog(0x101316, 6.2, 12);
      this.#environmentRoot = createWorkspace1122Environment();
      this.#scene.add(this.#environmentRoot);
    }

    const workspace = this.#environment === "workspace-1122";
    const hemi = new THREE.HemisphereLight(
      0xeaf2ff,
      0x293341,
      workspace ? 1.35 : 2.4,
    );
    const key = new THREE.DirectionalLight(0xffead6, workspace ? 2.35 : 3.2);
    key.position.set(2.4, 3.4, 3);
    key.castShadow = true;
    const rim = new THREE.DirectionalLight(0x83a8ff, workspace ? 1.45 : 2.1);
    rim.position.set(-2, 2.2, -1.5);
    this.#scene.add(hemi, key, rim);

    if (this.#environment === "studio") {
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(0.72, 48),
        new THREE.ShadowMaterial({ opacity: 0.16 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.045;
      ground.receiveShadow = true;
      this.#scene.add(ground);
    }
    this.#camera.position.copy(this.#cameraGoal);
    this.#cameraTarget.copy(this.#cameraTargetGoal);
    this.#camera.lookAt(this.#cameraTargetGoal);
    if (this.#interactiveCamera) {
      const controls = new OrbitControls(this.#camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.enablePan = true;
      controls.enableZoom = true;
      controls.minDistance = 1.35;
      controls.maxDistance = 8;
      controls.minPolarAngle = THREE.MathUtils.degToRad(28);
      controls.maxPolarAngle = THREE.MathUtils.degToRad(88);
      controls.target.copy(this.#cameraTargetGoal);
      controls.addEventListener("start", this.#startCameraInteraction);
      controls.update();
      this.#controls = controls;
    }
    this.#resizeObserver = new ResizeObserver(() => this.#resize());
    this.#resizeObserver.observe(container);
    this.#resize();
    this.#timer.connect(document);
    this.#timer.reset();
    this.#render();
  }

  async load(manifest: AvatarManifest): Promise<AvatarValidationResult> {
    this.unload();
    this.#manifest = manifest;
    this.setCameraMode(manifest.camera.defaultMode);
    let gltf: GLTF | undefined;
    const modelUrl = manifest.model.path.startsWith("/")
      ? manifest.model.path
      : `/avatars/${encodeURIComponent(manifest.id)}/${manifest.model.path}`;
    try {
      gltf = await new GLTFLoader().loadAsync(modelUrl);
    } catch (error) {
      if (!manifest.development?.proceduralFallback) throw error;
    }

    if (gltf) {
      this.#root = gltf.scene;
      this.#scene.add(gltf.scene);
      this.#mixer = new THREE.AnimationMixer(gltf.scene);
      for (const clip of gltf.animations)
        this.#clips.set(normalizeName(clip.name), clip);
      gltf.scene.traverse((node) => {
        if (normalizeName(node.name) === "eyebrows") {
          this.#eyebrows = node;
          this.#eyebrowsRestY = node.position.y;
        }
        if (normalizeName(node.name) === "eyes") {
          this.#eyes = node;
          this.#eyesRestScaleY = node.scale.y;
        }
        if (node instanceof THREE.Bone) {
          const name = normalizeName(node.name);
          this.#bones.set(name, node);
          this.#boneRest.set(name, node.rotation.clone());
        }
        if (node instanceof THREE.Mesh) {
          node.castShadow = true;
          node.frustumCulled = true;
          if (node instanceof THREE.SkinnedMesh) this.#skinnedMeshCount += 1;
          if (node.morphTargetDictionary && node.morphTargetInfluences)
            this.#morphMeshes.push(node as MorphMesh);
          const materials = Array.isArray(node.material)
            ? node.material
            : [node.material];
          materials.forEach(applyLightComplexion);
        }
      });
      const adaptation = createSkeletonAdapter(manifest.skeleton.adapter).adapt(
        gltf.scene,
        manifest.skeleton.boneMap,
      );
      this.#humanoid = adaptation.skeleton;
      if (this.#humanoid) {
        for (const name of HUMANOID_BONES) {
          const bone = this.#humanoid[name];
          this.#bones.set(normalizeName(name), bone);
          this.#boneRest.set(normalizeName(name), bone.rotation.clone());
        }
      }
      this.#fitModel(gltf.scene);
      this.#placeAvatarInEnvironment();
      this.#installJawFallback();
      await this.#loadExternalAnimations(manifest);
      return this.#validate(manifest, false);
    }

    this.#procedural = createProceduralMounir();
    this.#root = this.#procedural.root;
    this.#scene.add(this.#root);
    this.#placeAvatarInEnvironment();
    Object.entries(this.#procedural.joints).forEach(([name, node]) => {
      const normalized = normalizeName(name);
      this.#bones.set(normalized, node);
      this.#boneRest.set(normalized, node.rotation.clone());
    });
    return this.#validate(manifest, true);
  }

  unload(): void {
    if (this.#root) {
      this.#scene.remove(this.#root);
      this.#root.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.geometry.dispose();
          const materials = Array.isArray(node.material)
            ? node.material
            : [node.material];
          materials.forEach((entry) => entry.dispose());
        }
      });
    }
    this.#mixer?.stopAllAction();
    this.#root = undefined;
    this.#mixer = undefined;
    this.#currentAction = undefined;
    this.#gestureAction = undefined;
    this.#manifest = undefined;
    this.#humanoid = undefined;
    this.#skinnedMeshCount = 0;
    this.#procedural = undefined;
    this.#clips.clear();
    this.#assetWarnings = [];
    this.#bones.clear();
    this.#boneRest.clear();
    this.#morphMeshes = [];
    this.#jawFallback = undefined;
    this.#jawFallbackScale = undefined;
    this.#eyebrows = undefined;
    this.#eyes = undefined;
    this.#visemes.clear();
    this.#gesture = undefined;
    this.#state = "offline";
    this.#expression = "neutral";
    this.#rootBasePosition.set(0, 0, 0);
  }

  destroy(): void {
    this.unload();
    this.#disposed = true;
    cancelAnimationFrame(this.#frameHandle);
    this.#resizeObserver?.disconnect();
    this.#controls?.removeEventListener("start", this.#startCameraInteraction);
    this.#controls?.dispose();
    this.#controls = undefined;
    if (this.#environmentRoot) {
      this.#scene.remove(this.#environmentRoot);
      disposeEnvironment(this.#environmentRoot);
      this.#environmentRoot = undefined;
    }
    this.#timer.dispose();
    this.#renderer?.dispose();
    this.#renderer?.domElement.remove();
  }

  setState(state: AvatarState, _previous: AvatarState): void {
    this.#state = state;
    const clip = this.#findClip(
      environmentAnimationState(this.#environment, state),
    );
    if (!clip || !this.#mixer) return;
    const action = this.#mixer.clipAction(clip);
    const crossfade = (this.#manifest?.animations.crossfadeMs ?? 300) / 1000;
    action.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(crossfade).play();
    this.#currentAction?.fadeOut(crossfade);
    this.#currentAction = action;
  }

  setEmotion(emotion: AvatarEmotion): void {
    this.#emotion = emotion;
  }

  setExpression(expression: AvatarExpression): void {
    this.#expression = expression;
  }

  playGesture(gesture: AvatarGesture): void {
    const clip = this.#findClip(gesture);
    const useSubtleOverlay =
      this.#environment === "workspace-1122" ||
      (this.#manifest?.animations.additiveGestures?.includes(gesture) ?? false);
    if (clip && this.#mixer && !useSubtleOverlay) {
      const action = this.#mixer.clipAction(clip);
      if (action === this.#currentAction) {
        this.#gestureAction?.fadeOut(0.15);
        this.#gestureAction = undefined;
        this.#gesture = {
          name: gesture,
          elapsed: 0,
          duration: gesture === "present" ? 1.8 : 1.35,
          clipDriven: true,
        };
        return;
      }
      action.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.2).play();
      action.clampWhenFinished = true;
      this.#gestureAction?.fadeOut(0.15);
      this.#gestureAction = action;
      const duration = clip.duration;
      this.#gesture = {
        name: gesture,
        elapsed: 0,
        duration,
        clipDriven: true,
      };
      return;
    }
    this.#gesture = {
      name: gesture,
      elapsed: 0,
      duration: gesture === "explain" || gesture === "present" ? 1.8 : 1.35,
      clipDriven: false,
    };
  }

  lookAt(target: LookTarget): void {
    if (typeof target === "object") {
      this.#trackCamera = false;
      this.#lookTarget.set(target.x, target.y, target.z);
      return;
    }
    this.#trackCamera = target === "camera" || target === "user";
    if (target === "left") this.#lookTarget.set(-1.25, 1.45, 1.4);
    else if (target === "right" || target === "screen")
      this.#lookTarget.set(1.25, 1.45, 1.4);
    else this.#lookTarget.copy(this.#camera.position);
  }

  setViseme(viseme: Viseme, weight: number): void {
    this.#visemes.set(viseme, weight);
  }

  setCameraMode(mode: CameraMode): void {
    this.#cameraMode = mode;
    this.#cameraUserControlled = false;
    const preset =
      this.#environment === "workspace-1122"
        ? workspaceCameraPreset(mode)
        : CAMERA_PRESETS[mode];
    this.#cameraGoal.set(...preset.position);
    this.#cameraTargetGoal.set(...preset.target);
  }

  zoomCamera(amount: number): void {
    const direction = this.#camera.position.clone().sub(this.#cameraTarget);
    const distance = THREE.MathUtils.clamp(
      direction.length() + amount,
      1.35,
      8,
    );
    direction.normalize();
    this.#camera.position
      .copy(this.#cameraTarget)
      .addScaledVector(direction, distance);
    this.#cameraGoal.copy(this.#camera.position);
    this.#cameraTargetGoal.copy(this.#cameraTarget);
    this.#cameraUserControlled = true;
    this.#controls?.update();
  }

  resetCameraInteraction(): void {
    this.setCameraMode(this.#cameraMode);
  }

  enter(): void {
    if (this.#root) this.#root.scale.setScalar(1);
  }
  exit(): void {
    if (this.#root) this.#root.scale.setScalar(0.001);
  }

  #render = (timestamp?: number): void => {
    if (this.#disposed) return;
    this.#frameHandle = requestAnimationFrame(this.#render);
    this.#timer.update(timestamp);
    const delta = Math.min(this.#timer.getDelta(), 0.05);
    this.#elapsed += delta;
    this.#mixer?.update(delta);
    this.#updateCamera(delta);
    this.#updateMicroMotion(delta);
    this.#updateFace(delta);
    this.#updateGaze(delta);
    this.#updateGesture(delta);
    this.#applyWorkspaceDeskPose();
    this.#renderer?.render(this.#scene, this.#camera);
    this.#fpsElapsed += delta;
    this.#fpsFrames += 1;
    if (this.#fpsElapsed >= 0.5) {
      this.#callbacks?.onFrame?.(
        Math.round(this.#fpsFrames / this.#fpsElapsed),
      );
      this.#fpsElapsed = 0;
      this.#fpsFrames = 0;
    }
  };

  #updateCamera(delta: number): void {
    if (this.#cameraUserControlled) {
      this.#controls?.update();
      this.#cameraTarget.copy(this.#controls?.target ?? this.#cameraTarget);
      return;
    }
    const alpha = 1 - Math.exp(-delta * 5);
    this.#camera.position.lerp(this.#cameraGoal, alpha);
    this.#cameraTarget.lerp(this.#cameraTargetGoal, alpha);
    if (this.#controls) {
      this.#controls.target.copy(this.#cameraTarget);
      this.#controls.update();
    } else this.#camera.lookAt(this.#cameraTarget);
  }

  #updateMicroMotion(delta: number): void {
    if (!this.#root) return;
    const energy =
      this.#emotion === "excited"
        ? 1.35
        : this.#emotion === "serious"
          ? 0.65
          : 1;
    const stateEnergy =
      this.#state === "speaking" || this.#state === "presenting"
        ? 1.3
        : this.#state === "thinking"
          ? 0.7
          : 1;
    const breath = Math.sin(this.#elapsed * 1.65) * 0.006 * energy;
    this.#root.position.y = this.#rootBasePosition.y + breath;
    const spine = this.#bones.get(normalizeName("chest"));
    if (spine && this.#procedural) {
      spine.rotation.z = THREE.MathUtils.lerp(
        spine.rotation.z,
        Math.sin(this.#elapsed * 0.42) * 0.008 * stateEnergy,
        delta * 2,
      );
      spine.rotation.x = THREE.MathUtils.lerp(
        spine.rotation.x,
        this.#state === "thinking" ? 0.045 : 0,
        delta * 2.5,
      );
    }
    if (this.#procedural && !this.#gesture)
      this.#applyProceduralState(delta, stateEnergy);
  }

  #applyProceduralState(delta: number, energy: number): void {
    const left = this.#bones.get(normalizeName("leftUpperArm"));
    const right = this.#bones.get(normalizeName("rightUpperArm"));
    if (!left || !right) return;
    let leftX = 0,
      rightX = 0,
      leftZ = -0.04,
      rightZ = 0.04;
    if (this.#state === "thinking") {
      rightX = -0.34;
      rightZ = -0.28;
    }
    if (this.#state === "speaking") {
      leftX = -0.12 + Math.sin(this.#elapsed * 2.1) * 0.08;
      rightX = -0.18 + Math.sin(this.#elapsed * 2.1 + 1.1) * 0.1;
      leftZ = -0.16;
      rightZ = 0.16;
    }
    if (this.#state === "presenting") {
      leftX = -0.22;
      rightX = -0.4;
      leftZ = -0.25;
      rightZ = 0.38;
    }
    const alpha = Math.min(1, delta * 5 * energy);
    left.rotation.x = THREE.MathUtils.lerp(left.rotation.x, leftX, alpha);
    right.rotation.x = THREE.MathUtils.lerp(right.rotation.x, rightX, alpha);
    left.rotation.z = THREE.MathUtils.lerp(left.rotation.z, leftZ, alpha);
    right.rotation.z = THREE.MathUtils.lerp(right.rotation.z, rightZ, alpha);
  }

  #updateFace(delta: number): void {
    this.#blinkElapsed += delta;
    const blinkTime = this.#blinkElapsed - this.#nextBlink;
    const blink =
      blinkTime > 0 && blinkTime < 0.16
        ? Math.sin((blinkTime / 0.16) * Math.PI)
        : 0;
    if (blinkTime >= 0.16) {
      this.#blinkElapsed = 0;
      this.#nextBlink = 2.2 + Math.random() * 3.3;
    }
    const emotion = EMOTION_MORPHS[this.#emotion];
    const expression = EXPRESSION_MORPHS[this.#expression];
    const mouthWeight = Math.min(
      1,
      [...this.#visemes.entries()].reduce(
        (sum, [key, value]) => (key === "sil" ? sum : sum + value),
        0,
      ),
    );
    for (const target of this.#morphMeshes) {
      for (const [name, index] of Object.entries(
        target.morphTargetDictionary,
      )) {
        const normalized = normalizeName(name);
        let desired = 0;
        for (const [emotionName, value] of Object.entries(emotion))
          if (normalizeName(emotionName) === normalized) desired = value;
        for (const [expressionName, value] of Object.entries(expression))
          if (normalizeName(expressionName) === normalized)
            desired = Math.max(desired, value);
        if (
          normalized === normalizeName("eyeBlinkLeft") ||
          normalized === normalizeName("eyeBlinkRight") ||
          normalized === normalizeName("eyesBlinkLeft") ||
          normalized === normalizeName("eyesBlinkRight")
        )
          desired = Math.max(desired, blink);
        if (
          normalized === normalizeName("eyeLookUpLeft") ||
          normalized === normalizeName("eyeLookUpRight")
        )
          desired = Math.max(desired, Math.max(0, -this.#gazePitch) * 1.8);
        if (
          normalized === normalizeName("eyeLookDownLeft") ||
          normalized === normalizeName("eyeLookDownRight")
        )
          desired = Math.max(desired, Math.max(0, this.#gazePitch) * 1.8);
        if (
          normalized === normalizeName("eyeLookInLeft") ||
          normalized === normalizeName("eyeLookOutRight")
        )
          desired = Math.max(desired, Math.max(0, this.#gazeYaw) * 1.5);
        if (
          normalized === normalizeName("eyeLookOutLeft") ||
          normalized === normalizeName("eyeLookInRight")
        )
          desired = Math.max(desired, Math.max(0, -this.#gazeYaw) * 1.5);
        for (const [viseme, weight] of this.#visemes)
          if (
            normalized === normalizeName(`viseme_${viseme}`) ||
            normalized === normalizeName(viseme)
          )
            desired = Math.max(desired, weight);
        const current = target.morphTargetInfluences[index] ?? 0;
        target.morphTargetInfluences[index] = THREE.MathUtils.lerp(
          current,
          desired,
          Math.min(1, delta * 12),
        );
      }
    }
    if (this.#procedural) {
      const smile =
        Math.max(emotion.mouthSmileLeft ?? 0, expression.mouthSmileLeft ?? 0) +
        Math.max(emotion.mouthSmileRight ?? 0, expression.mouthSmileRight ?? 0);
      this.#procedural.face.mouth.scale.y = THREE.MathUtils.lerp(
        this.#procedural.face.mouth.scale.y,
        0.45 + mouthWeight * 1.8,
        Math.min(1, delta * 12),
      );
      this.#procedural.face.mouth.rotation.z = Math.PI / 2 - smile * 0.05;
      this.#procedural.face.leftEye.scale.y = Math.max(0.08, 1 - blink);
      this.#procedural.face.rightEye.scale.y = Math.max(0.08, 1 - blink);
      const brow = Math.max(
        emotion.browInnerUp ?? 0,
        expression.browInnerUp ?? 0,
      );
      this.#procedural.face.leftBrow.position.y = 0.066 + brow * 0.018;
      this.#procedural.face.rightBrow.position.y = 0.066 + brow * 0.018;
    }
    if (this.#jawFallback && this.#jawFallbackScale) {
      this.#jawFallback.visible = mouthWeight > 0.01;
      this.#jawFallback.scale.set(
        this.#jawFallbackScale.x * (0.32 + mouthWeight * 1.35),
        this.#jawFallbackScale.y,
        this.#jawFallbackScale.z,
      );
    }
    const browOffset =
      this.#expression === "concerned"
        ? 0.006
        : this.#expression === "listening"
          ? 0.003
          : this.#expression === "positive"
            ? 0.002
            : this.#expression === "focused" || this.#expression === "thinking"
              ? -0.002
              : 0;
    if (this.#eyebrows)
      this.#eyebrows.position.y = THREE.MathUtils.lerp(
        this.#eyebrows.position.y,
        this.#eyebrowsRestY + browOffset,
        Math.min(1, delta * 8),
      );
    if (this.#eyes) {
      const eyeScale =
        this.#expression === "focused" || this.#expression === "thinking"
          ? 0.97
          : this.#expression === "positive" || this.#expression === "listening"
            ? 1.015
            : 1;
      this.#eyes.scale.y = THREE.MathUtils.lerp(
        this.#eyes.scale.y,
        this.#eyesRestScaleY * eyeScale,
        Math.min(1, delta * 8),
      );
    }
  }

  #updateGaze(delta: number): void {
    const head = this.#bones.get(normalizeName("head"));
    const neck = this.#bones.get(normalizeName("neck"));
    if (!head || !this.#root) return;
    if (this.#trackCamera) this.#lookTarget.copy(this.#camera.position);
    if (this.#elapsed >= this.#nextGazeShift) {
      const thinking = this.#state === "thinking";
      this.#gazeDriftGoal.set(
        (Math.random() - 0.5) * (thinking ? 0.15 : 0.035),
        (Math.random() - 0.5) * (thinking ? 0.08 : 0.024),
      );
      this.#nextGazeShift = this.#elapsed + 0.75 + Math.random() * 1.8;
    }
    this.#gazeDrift.lerp(this.#gazeDriftGoal, Math.min(1, delta * 8));
    const world = new THREE.Vector3();
    head.getWorldPosition(world);
    const direction = this.#lookTarget.clone().sub(world).normalize();
    const yaw = THREE.MathUtils.clamp(
      Math.atan2(direction.x, direction.z) + this.#gazeDrift.x,
      -Math.PI / 4,
      Math.PI / 4,
    );
    const pitch = THREE.MathUtils.clamp(
      -Math.asin(direction.y) + this.#gazeDrift.y,
      -THREE.MathUtils.degToRad(20),
      THREE.MathUtils.degToRad(20),
    );
    this.#gazeYaw = yaw;
    this.#gazePitch = pitch;
    const thinkingOffset = this.#state === "thinking" ? 0.16 : 0;
    const emotionPitch =
      this.#emotion === "confident"
        ? -0.025
        : this.#emotion === "concerned"
          ? 0.035
          : 0;
    const alpha = Math.min(1, delta * 3.8);
    const rest = this.#boneRest.get(normalizeName("head"));
    head.rotation.y = THREE.MathUtils.lerp(
      head.rotation.y,
      (rest?.y ?? 0) + yaw * 0.45 + thinkingOffset,
      alpha,
    );
    head.rotation.x = THREE.MathUtils.lerp(
      head.rotation.x,
      (rest?.x ?? 0) +
        pitch * 0.4 +
        emotionPitch +
        (this.#state === "thinking" ? 0.08 : 0),
      alpha,
    );
    if (neck) {
      const neckRest = this.#boneRest.get(normalizeName("neck"));
      neck.rotation.y = THREE.MathUtils.lerp(
        neck.rotation.y,
        (neckRest?.y ?? 0) + yaw * 0.28,
        alpha,
      );
      neck.rotation.x = THREE.MathUtils.lerp(
        neck.rotation.x,
        (neckRest?.x ?? 0) + pitch * 0.22,
        alpha,
      );
    }
  }

  #updateGesture(delta: number): void {
    if (!this.#gesture) return;
    this.#gesture.elapsed += delta;
    if (!this.#gesture.clipDriven) this.#applyAdditiveGesture(this.#gesture);
    if (this.#gesture.elapsed >= this.#gesture.duration) {
      const gesture = this.#gesture.name;
      this.#gesture = undefined;
      this.#gestureAction?.fadeOut(0.2);
      this.#gestureAction = undefined;
      this.#callbacks?.onGestureComplete(gesture);
    }
  }

  #applyAdditiveGesture(gesture: {
    name: AvatarGesture;
    elapsed: number;
    duration: number;
    clipDriven: boolean;
  }): void {
    const t = gesture.elapsed / gesture.duration;
    const envelope = Math.sin(Math.min(1, t) * Math.PI);
    const left = this.#bones.get(normalizeName("leftUpperArm"));
    const right = this.#bones.get(normalizeName("rightUpperArm"));
    const forearm = this.#bones.get(normalizeName("rightLowerArm"));
    const head = this.#bones.get(normalizeName("head"));
    if (!left || !right || !forearm || !head) return;
    if (gesture.name === "agree") {
      head.rotation.x += Math.sin(t * Math.PI * 4) * 0.12 * envelope;
    } else if (gesture.name === "disagree") {
      head.rotation.y += Math.sin(t * Math.PI * 4) * 0.18 * envelope;
    } else if (gesture.name === "think") {
      head.rotation.z += 0.06 * envelope;
      right.rotation.x -= 0.2 * envelope;
      right.rotation.z -= 0.18 * envelope;
    } else if (["explain", "present", "success"].includes(gesture.name)) {
      const amount = gesture.name === "success" ? 0.5 : 0.34;
      left.rotation.z -= amount * envelope;
      right.rotation.z += amount * envelope;
      left.rotation.x -= 0.24 * envelope;
      right.rotation.x -= 0.24 * envelope;
      forearm.rotation.x -= 0.18 * envelope;
    }
  }

  #applyWorkspaceDeskPose(): void {
    if (
      this.#environment !== "workspace-1122" ||
      !["idle", "listening", "thinking", "speaking"].includes(this.#state)
    )
      return;
    this.#poseArmAtDesk(
      "leftUpperArm",
      "leftLowerArm",
      "leftHand",
      new THREE.Vector3(-0.13, 0.84, -0.31),
      new THREE.Vector3(-1, -0.2, 0.15),
    );
    this.#poseArmAtDesk(
      "rightUpperArm",
      "rightLowerArm",
      "rightHand",
      new THREE.Vector3(0.2, 0.84, -0.31),
      new THREE.Vector3(1, -0.2, 0.15),
    );
  }

  #poseArmAtDesk(
    upperName: string,
    lowerName: string,
    handName: string,
    target: THREE.Vector3,
    bendHint: THREE.Vector3,
  ): void {
    const upper = this.#bones.get(normalizeName(upperName));
    const lower = this.#bones.get(normalizeName(lowerName));
    const hand = this.#bones.get(normalizeName(handName));
    if (!upper || !lower || !hand) return;
    this.#root?.updateMatrixWorld(true);
    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const elbow = lower.getWorldPosition(new THREE.Vector3());
    const wrist = hand.getWorldPosition(new THREE.Vector3());
    const upperLength = Math.max(0.01, shoulder.distanceTo(elbow));
    const lowerLength = Math.max(0.01, elbow.distanceTo(wrist));
    const towardTarget = target.clone().sub(shoulder);
    const distance = THREE.MathUtils.clamp(
      towardTarget.length(),
      Math.abs(upperLength - lowerLength) + 0.001,
      upperLength + lowerLength - 0.001,
    );
    towardTarget.normalize();
    const elbowAlong =
      (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
    const elbowOut = Math.sqrt(Math.max(0, upperLength ** 2 - elbowAlong ** 2));
    const bend = bendHint
      .clone()
      .addScaledVector(towardTarget, -bendHint.dot(towardTarget))
      .normalize();
    const desiredElbow = shoulder
      .clone()
      .addScaledVector(towardTarget, elbowAlong)
      .addScaledVector(bend, elbowOut);
    this.#rotateBoneToward(upper, lower, desiredElbow);
    this.#root?.updateMatrixWorld(true);
    this.#rotateBoneToward(lower, hand, target);
  }

  #rotateBoneToward(
    bone: THREE.Object3D,
    endpoint: THREE.Object3D,
    target: THREE.Vector3,
  ): void {
    const origin = bone.getWorldPosition(new THREE.Vector3());
    const currentDirection = endpoint
      .getWorldPosition(new THREE.Vector3())
      .sub(origin)
      .normalize();
    const targetDirection = target.clone().sub(origin).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(
      currentDirection,
      targetDirection,
    );
    const worldRotation = bone.getWorldQuaternion(new THREE.Quaternion());
    worldRotation.premultiply(delta);
    if (bone.parent) {
      const parentRotation = bone.parent
        .getWorldQuaternion(new THREE.Quaternion())
        .invert();
      bone.quaternion.copy(parentRotation.multiply(worldRotation));
    } else bone.quaternion.copy(worldRotation);
    bone.updateMatrixWorld(true);
  }

  #findClip(semantic: string): THREE.AnimationClip | undefined {
    const mapped =
      this.#manifest?.animations.clipMap[
        semantic as AvatarState | AvatarGesture
      ] ?? semantic;
    const wanted = stateClipName(mapped);
    return (
      this.#clips.get(wanted) ??
      [...this.#clips.entries()].find(([name]) => name.includes(wanted))?.[1]
    );
  }

  #validate(
    manifest: AvatarManifest,
    fallback: boolean,
  ): AvatarValidationResult {
    if (fallback) return this.#fallbackValidation(manifest);
    const boneNames = new Set(this.#bones.keys());
    const morphNames = new Set<string>();
    this.#morphMeshes.forEach((mesh) =>
      Object.keys(mesh.morphTargetDictionary).forEach((name) =>
        morphNames.add(normalizeName(name)),
      ),
    );
    const missingBones = HUMANOID_BONES.filter(
      (name) => !boneNames.has(normalizeName(name)),
    );
    const missingFace = REQUIRED_FACE.filter(
      (name) => !morphNames.has(normalizeName(name)),
    );
    const missingVisemes = REQUIRED_VISEMES.filter(
      (name) =>
        !morphNames.has(normalizeName(`viseme_${name}`)) &&
        !morphNames.has(normalizeName(name)),
    );
    const head = !missingBones.includes("head");
    const hands =
      !missingBones.includes("leftHand") && !missingBones.includes("rightHand");
    const feet =
      !missingBones.includes("leftFoot") && !missingBones.includes("rightFoot");
    const animations = [...this.#clips.values()].map((clip) => clip.name);
    const faceAvailable =
      manifest.capabilities.facialExpressions && missingFace.length === 0;
    const visemesAvailable =
      manifest.capabilities.visemes && missingVisemes.length === 0;
    const l1 =
      this.#skinnedMeshCount > 0 &&
      missingBones.length === 0 &&
      head &&
      hands &&
      feet &&
      animations.length > 0;
    const compatibilityLevel =
      visemesAvailable && faceAvailable
        ? "L3"
        : faceAvailable
          ? "L2"
          : l1
            ? "L1"
            : "L0";
    return {
      valid: l1,
      compatibilityLevel,
      model: { valid: Boolean(this.#root), format: "GLB" },
      mesh: {
        valid: this.#skinnedMeshCount > 0,
        skinnedMeshCount: this.#skinnedMeshCount,
      },
      skeleton: {
        valid: missingBones.length === 0,
        missing: [...missingBones],
      },
      head: { valid: head },
      hands: { valid: hands },
      feet: { valid: feet },
      animations: {
        valid: animations.length > 0,
        count: animations.length,
        names: animations,
      },
      face: { available: faceAvailable, missing: [...missingFace] },
      visemes: { available: visemesAvailable, missing: [...missingVisemes] },
      capabilities: manifest.capabilities,
      warnings: [...this.#assetWarnings],
    };
  }

  #fallbackValidation(manifest: AvatarManifest): AvatarValidationResult {
    return {
      valid: false,
      compatibilityLevel: "L0",
      model: { valid: true, format: "unknown" },
      mesh: { valid: false, skinnedMeshCount: 0 },
      skeleton: { valid: false, missing: [...HUMANOID_BONES] },
      head: { valid: true },
      hands: { valid: true },
      feet: { valid: true },
      animations: { valid: false, count: 0, names: [] },
      face: { available: false, missing: [...REQUIRED_FACE] },
      visemes: { available: false, missing: [...REQUIRED_VISEMES] },
      capabilities: manifest.capabilities,
      warnings: [
        "Using the development procedural fallback; the GLB did not load.",
      ],
    };
  }

  async #loadExternalAnimations(manifest: AvatarManifest): Promise<void> {
    const entries = Object.entries(manifest.animations.clipMap).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    );
    await Promise.all(
      entries.map(async ([semantic, asset]) => {
        if (!/\.(fbx|glb|gltf)$/i.test(asset)) return;
        const url = asset.startsWith("/")
          ? asset
          : `/avatars/${encodeURIComponent(manifest.id)}/${asset}`;
        try {
          let clips: THREE.AnimationClip[] = [];
          if (/\.fbx$/i.test(asset))
            clips = (await new FBXLoader().loadAsync(url)).animations;
          else clips = (await new GLTFLoader().loadAsync(url)).animations;
          const clip = clips[0];
          if (!clip) throw new Error("file contains no animation clip");
          this.#clips.set(normalizeName(semantic), clip);
          this.#clips.set(stateClipName(asset), clip);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          this.#assetWarnings.push(
            `Animation '${semantic}' could not load from ${asset}: ${message}`,
          );
        }
      }),
    );
  }

  #fitModel(root: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    if (size.y <= 0) return;
    const scale = 1.8 / size.y;
    root.scale.setScalar(scale);
    const scaledBox = new THREE.Box3().setFromObject(root);
    const center = scaledBox.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.y -= scaledBox.min.y;
    root.position.z -= center.z;
  }

  #placeAvatarInEnvironment(): void {
    if (!this.#root) return;
    if (this.#environment === "workspace-1122") {
      this.#root.position.x -= 0.28;
      this.#root.position.y -= 0.27;
      this.#root.position.z -= 0.72;
    }
    this.#rootBasePosition.copy(this.#root.position);
  }

  #installJawFallback(): void {
    const hasMouthMorph = this.#morphMeshes.some((mesh) =>
      Object.keys(mesh.morphTargetDictionary).some((name) => {
        const normalized = normalizeName(name);
        return (
          normalized === normalizeName("jawOpen") ||
          REQUIRED_VISEMES.some(
            (viseme) =>
              normalized === normalizeName(viseme) ||
              normalized === normalizeName(`viseme_${viseme}`),
          )
        );
      }),
    );
    const head = this.#bones.get(normalizeName("head"));
    if (hasMouthMorph || !head || !this.#root) return;
    this.#root.updateMatrixWorld(true);
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    const headScale = head.getWorldScale(new THREE.Vector3());
    const mouthWorld = headWorld
      .clone()
      .add(new THREE.Vector3(0, -0.095, 0.085));
    const mouth = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.007, 0.038, 3, 12),
      new THREE.MeshStandardMaterial({
        color: 0x4a2024,
        roughness: 0.72,
        metalness: 0,
      }),
    );
    mouth.name = "1122_JawFallback";
    mouth.position.copy(head.worldToLocal(mouthWorld));
    mouth.rotation.z = Math.PI / 2;
    mouth.scale.set(
      1 / Math.max(0.0001, Math.abs(headScale.x)),
      1 / Math.max(0.0001, Math.abs(headScale.y)),
      1 / Math.max(0.0001, Math.abs(headScale.z)),
    );
    mouth.visible = false;
    mouth.castShadow = false;
    head.add(mouth);
    this.#jawFallback = mouth;
    this.#jawFallbackScale = mouth.scale.clone();
  }

  #resize(): void {
    if (!this.#container || !this.#renderer) return;
    const width = Math.max(1, this.#container.clientWidth);
    const height = Math.max(1, this.#container.clientHeight);
    this.#renderer.setSize(width, height, false);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
  }
}
