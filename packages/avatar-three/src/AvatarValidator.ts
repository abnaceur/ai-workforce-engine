import * as THREE from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  HUMANOID_BONES,
  type AvatarCapabilities,
  type AvatarValidationResult,
  type HumanoidBoneName,
} from "@1122/avatar-protocol";
import { REQUIRED_FACE, REQUIRED_VISEMES } from "./constants.js";

export const QUATERNIUS_BONE_MAP: Record<HumanoidBoneName, string> = {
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
};

const normalize = (name: string) =>
  name.replace(/[^a-z0-9]/gi, "").toLowerCase();

function parseGlb(data: ArrayBuffer): Promise<GLTF> {
  return new Promise((resolve, reject) =>
    new GLTFLoader().parse(data, "", resolve, reject),
  );
}

export async function validateAvatarGLB(
  file: File,
): Promise<AvatarValidationResult> {
  const gltf = await parseGlb(await file.arrayBuffer());
  const bones = new Set<string>();
  const morphs = new Set<string>();
  let skinnedMeshCount = 0;
  gltf.scene.traverse((node) => {
    if (node instanceof THREE.Bone) bones.add(node.name);
    if (node instanceof THREE.SkinnedMesh) skinnedMeshCount += 1;
    if (node instanceof THREE.Mesh && node.morphTargetDictionary) {
      Object.keys(node.morphTargetDictionary).forEach((name) =>
        morphs.add(normalize(name)),
      );
    }
  });
  const missing = HUMANOID_BONES.filter(
    (bone) => !bones.has(QUATERNIUS_BONE_MAP[bone]),
  );
  const missingFace = REQUIRED_FACE.filter(
    (name) => !morphs.has(normalize(name)),
  );
  const missingVisemes = REQUIRED_VISEMES.filter(
    (name) =>
      !morphs.has(normalize(name)) && !morphs.has(normalize(`viseme_${name}`)),
  );
  const head = !missing.includes("head");
  const hands = !missing.includes("leftHand") && !missing.includes("rightHand");
  const feet = !missing.includes("leftFoot") && !missing.includes("rightFoot");
  const l1 =
    skinnedMeshCount > 0 && missing.length === 0 && gltf.animations.length > 0;
  const face = missingFace.length === 0;
  const visemes = missingVisemes.length === 0;
  const capabilities: AvatarCapabilities = {
    body: skinnedMeshCount > 0,
    humanoidRig: missing.length === 0,
    animations: gltf.animations.length > 0,
    gestures: gltf.animations.length > 0,
    headTracking: head,
    eyeTracking: face,
    facialExpressions: face,
    visemes,
    speech: visemes,
  };
  return {
    valid: l1,
    compatibilityLevel:
      visemes && face && l1 ? "L3" : face && l1 ? "L2" : l1 ? "L1" : "L0",
    model: { valid: true, format: "GLB" },
    mesh: { valid: skinnedMeshCount > 0, skinnedMeshCount },
    skeleton: { valid: missing.length === 0, missing: [...missing] },
    head: { valid: head },
    hands: { valid: hands },
    feet: { valid: feet },
    animations: {
      valid: gltf.animations.length > 0,
      count: gltf.animations.length,
      names: gltf.animations.map((clip) => clip.name),
    },
    face: { available: face, missing: [...missingFace] },
    visemes: { available: visemes, missing: [...missingVisemes] },
    capabilities,
    warnings: l1
      ? []
      : ["This file does not yet meet every 1122 Avatar L1 requirement."],
  };
}
