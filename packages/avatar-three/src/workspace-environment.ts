import * as THREE from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AvatarState, CameraMode } from "@1122/avatar-protocol";

export type AvatarEnvironmentId = "studio" | "workspace-1122";

const ASSET_ROOT = "/environments/kenney-furniture-kit";
const READY_ROOM_ROOT = "/environments/blenderboom-desk-scene";
const READY_ROOM_URL = `${READY_ROOM_ROOT}/room.glb`;

const WORKSPACE_CAMERA_PRESETS: Record<
  CameraMode,
  { position: [number, number, number]; target: [number, number, number] }
> = {
  portrait: { position: [0.2, 1.55, 2.2], target: [0, 1.48, -0.45] },
  "half-body": { position: [0.65, 1.38, 3.4], target: [0, 1.14, -0.4] },
  "full-body": { position: [1.15, 1.55, 5.5], target: [0, 0.95, -0.35] },
  meeting: { position: [0.72, 1.42, 3.75], target: [0, 1.12, -0.42] },
};

interface AssetPlacement {
  readonly name: string;
  readonly targetSize: number;
  readonly sizeAxis: "x" | "y" | "z";
  readonly position: readonly [number, number, number];
  readonly rotationY?: number;
}

const ASSET_PLACEMENTS: readonly AssetPlacement[] = [
  {
    name: "floorFull",
    targetSize: 6,
    sizeAxis: "x",
    position: [0, -0.16, -0.55],
  },
  {
    name: "wallWindowSlide",
    targetSize: 3.8,
    sizeAxis: "y",
    position: [-1.48, -0.02, -3.05],
  },
  {
    name: "wall",
    targetSize: 3.8,
    sizeAxis: "y",
    position: [1.48, -0.02, -3.05],
  },
  {
    name: "wall",
    targetSize: 3.8,
    sizeAxis: "y",
    position: [-3, -0.02, -1.55],
    rotationY: Math.PI / 2,
  },
  {
    name: "wall",
    targetSize: 3.8,
    sizeAxis: "y",
    position: [-3, -0.02, 1.35],
    rotationY: Math.PI / 2,
  },
  {
    name: "rugRectangle",
    targetSize: 4.4,
    sizeAxis: "x",
    position: [0, 0.02, -0.35],
  },
  {
    name: "desk",
    targetSize: 0.79,
    sizeAxis: "y",
    position: [0, 0.02, 0.02],
    rotationY: Math.PI,
  },
  {
    name: "chairDesk",
    targetSize: 1.22,
    sizeAxis: "y",
    position: [-0.28, 0.02, -0.93],
    rotationY: 0,
  },
  {
    name: "laptop",
    targetSize: 0.62,
    sizeAxis: "x",
    position: [0.08, 0.8, -0.12],
    rotationY: Math.PI,
  },
  {
    name: "computerKeyboard",
    targetSize: 0.42,
    sizeAxis: "x",
    position: [-0.25, 0.8, -0.05],
    rotationY: Math.PI,
  },
  {
    name: "computerMouse",
    targetSize: 0.1,
    sizeAxis: "x",
    position: [0.38, 0.8, -0.02],
  },
  {
    name: "bookcaseOpen",
    targetSize: 2.3,
    sizeAxis: "y",
    position: [-2.25, 0.02, -2.7],
  },
  {
    name: "books",
    targetSize: 0.42,
    sizeAxis: "x",
    position: [-2.25, 1.04, -2.5],
  },
  {
    name: "plantSmall3",
    targetSize: 0.72,
    sizeAxis: "y",
    position: [2.25, 0.02, -2.55],
  },
  {
    name: "lampRoundFloor",
    targetSize: 1.72,
    sizeAxis: "y",
    position: [-2.35, 0.02, -1.25],
  },
  {
    name: "pottedPlant",
    targetSize: 1.35,
    sizeAxis: "y",
    position: [2.55, 0.02, -2.55],
  },
  {
    name: "pottedPlant",
    targetSize: 0.95,
    sizeAxis: "y",
    position: [1.05, 0.02, -2.75],
  },
  {
    name: "plantSmall1",
    targetSize: 0.48,
    sizeAxis: "y",
    position: [-1.45, 0.81, 0.18],
  },
  {
    name: "plantSmall2",
    targetSize: 0.42,
    sizeAxis: "y",
    position: [1.42, 0.81, 0.15],
  },
  {
    name: "loungeDesignSofa",
    targetSize: 1.7,
    sizeAxis: "x",
    position: [1.85, 0.02, -1.8],
    rotationY: -Math.PI / 2,
  },
  {
    name: "tableCoffeeGlassSquare",
    targetSize: 0.78,
    sizeAxis: "x",
    position: [1.55, 0.02, -1.05],
  },
  {
    name: "kitchenBar",
    targetSize: 1.03,
    sizeAxis: "y",
    position: [2.1, 0.02, -2.7],
  },
  {
    name: "kitchenCoffeeMachine",
    targetSize: 0.42,
    sizeAxis: "y",
    position: [2.05, 1.05, -2.67],
  },
  {
    name: "televisionModern",
    targetSize: 1.25,
    sizeAxis: "x",
    position: [0.68, 1.42, -2.96],
  },
  {
    name: "lampWall",
    targetSize: 0.46,
    sizeAxis: "x",
    position: [-1.15, 2.45, -2.96],
  },
  {
    name: "lampWall",
    targetSize: 0.46,
    sizeAxis: "x",
    position: [1.62, 2.45, -2.96],
  },
  {
    name: "lampSquareFloor",
    targetSize: 1.62,
    sizeAxis: "y",
    position: [2.55, 0.02, -0.85],
  },
  {
    name: "lampRoundTable",
    targetSize: 0.48,
    sizeAxis: "y",
    position: [1.55, 0.48, -1.05],
  },
];

const WORKER_STATION_ASSETS = new Set([
  "desk",
  "chairDesk",
  "laptop",
  "computerKeyboard",
  "computerMouse",
]);

export function workspaceCameraPreset(mode: CameraMode) {
  return WORKSPACE_CAMERA_PRESETS[mode];
}

export function environmentAnimationState(
  environment: AvatarEnvironmentId,
  state: AvatarState,
): AvatarState {
  if (
    environment === "workspace-1122" &&
    ["idle", "listening", "thinking", "speaking"].includes(state)
  )
    return "sitting";
  return state;
}

function laptopLogoTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = "800 132px Inter, Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#f5f1e8";
    context.fillText("11", 190, 130);
    context.fillStyle = "#d5a84d";
    context.fillText("22", 325, 130);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function styleAuthoredAsset(root: THREE.Object3D, assetName: string): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = assetName !== "readyRoom";
    node.receiveShadow = true;
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    materials.forEach((entry) => {
      if (!(entry instanceof THREE.MeshStandardMaterial)) return;
      if (assetName === "readyRoom") {
        entry.clippingPlanes = [
          new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.42),
        ];
        entry.clipShadows = false;
        entry.roughness = Math.max(entry.roughness, 0.72);
        entry.color.lerp(new THREE.Color(0x8b969c), 0.2);
      } else if (assetName === "wall") entry.color.set(0x30363a);
      else if (assetName === "floorFull") entry.color.set(0x453b34);
      else if (assetName === "rugRectangle") entry.color.set(0x9f7c49);
      else if (assetName === "chairDesk") entry.color.multiplyScalar(0.62);
      else if (assetName === "loungeDesignSofa")
        entry.color.lerp(new THREE.Color(0xb18a5a), 0.45);
      if (assetName.startsWith("lamp")) {
        entry.emissive.set(assetName === "lampWall" ? 0x2dd4bf : 0xffc46b);
        entry.emissiveIntensity = assetName === "lampWall" ? 3.2 : 1.8;
      }
      entry.needsUpdate = true;
    });
  });
}

function placeAsset(
  root: THREE.Object3D,
  placement: AssetPlacement,
): THREE.Group {
  styleAuthoredAsset(root, placement.name);
  const initialBounds = new THREE.Box3().setFromObject(root);
  const initialSize = initialBounds.getSize(new THREE.Vector3());
  const axisSize = initialSize[placement.sizeAxis];
  root.scale.setScalar(axisSize > 0 ? placement.targetSize / axisSize : 1);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const center = bounds.getCenter(new THREE.Vector3());
  const pivot = new THREE.Group();
  pivot.name = `AuthoredAsset_${placement.name}`;
  root.position.set(-center.x, -bounds.min.y, -center.z);
  pivot.position.set(...placement.position);
  pivot.rotation.y = placement.rotationY ?? 0;
  pivot.add(root);
  return pivot;
}

function addLaptopBrand(room: THREE.Group): void {
  const logoMaterial = new THREE.MeshBasicMaterial({
    map: laptopLogoTexture(),
    transparent: true,
    toneMapped: false,
    depthWrite: false,
  });
  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.29, 0.14),
    logoMaterial,
  );
  logo.name = "1122_LaptopLogo";
  logo.position.set(0.08, 1.06, 0.17);
  room.add(logo);
}

async function populateReadyRoom(room: THREE.Group): Promise<void> {
  const loader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(`${READY_ROOM_ROOT}/`);
  loader.setDRACOLoader(dracoLoader);
  const [loaded, readyRoomGltf] = await Promise.all([
    Promise.all(
      ASSET_PLACEMENTS.filter((placement) =>
        WORKER_STATION_ASSETS.has(placement.name),
      ).map(async (placement) => {
        const gltf = await loader.loadAsync(
          `${ASSET_ROOT}/${placement.name}.glb`,
        );
        return placeAsset(gltf.scene, placement);
      }),
    ),
    loader.loadAsync(READY_ROOM_URL),
  ]);
  if (room.userData.disposed) {
    loaded.forEach(disposeEnvironment);
    disposeEnvironment(readyRoomGltf.scene);
    dracoLoader.dispose();
    return;
  }
  const readyRoom = readyRoomGltf.scene;
  readyRoom.name = "BlenderBoom_Ready_Desk_Room_CC0";
  readyRoom.scale.setScalar(0.8);
  readyRoom.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(readyRoom);
  const center = bounds.getCenter(new THREE.Vector3());
  readyRoom.position.set(-center.x, -bounds.min.y - 0.16, -center.z - 1.4);
  styleAuthoredAsset(readyRoom, "readyRoom");
  room.add(readyRoom, ...loaded);
  addLaptopBrand(room);
  dracoLoader.dispose();
  room.userData.ready = true;
}

export function createWorkspace1122Environment(): THREE.Group {
  const room = new THREE.Group();
  room.name = "1122_Workspace_BlenderBoom_Ready_Room_CC0";
  room.userData.source =
    "BlenderBoom BB_023 Desk Scene + Kenney worker station";
  room.userData.license = "CC0-1.0";
  room.userData.ready = false;

  const ambient = new THREE.PointLight(0xd8a64d, 4.5, 5.5, 2);
  ambient.name = "1122_DeskLight";
  ambient.position.set(-2.2, 2.45, -1.1);
  const leftLed = new THREE.PointLight(0x2dd4bf, 6.5, 4.2, 2);
  leftLed.name = "1122_LED_Left";
  leftLed.position.set(-1.15, 2.35, -2.55);
  const rightLed = new THREE.PointLight(0x60a5fa, 6.5, 4.2, 2);
  rightLed.name = "1122_LED_Right";
  rightLed.position.set(1.62, 2.35, -2.55);
  const loungeLight = new THREE.PointLight(0xffc46b, 4.2, 3.2, 2);
  loungeLight.name = "1122_LoungeLight";
  loungeLight.position.set(1.55, 1.65, -1.05);
  room.add(ambient, leftLed, rightLed, loungeLight);

  void populateReadyRoom(room).catch((error: unknown) => {
    room.userData.loadError =
      error instanceof Error
        ? error.message
        : "Environment assets failed to load";
  });
  return room;
}

export function disposeEnvironment(root: THREE.Object3D): void {
  root.userData.disposed = true;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    materials.forEach((entry) => {
      if (entry instanceof THREE.MeshBasicMaterial) entry.map?.dispose();
      entry.dispose();
    });
  });
}
