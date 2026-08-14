import * as THREE from "three";
import { HUMANOID_BONES, type HumanoidBoneName } from "@1122/avatar-protocol";

export interface HumanoidSkeleton {
  root: THREE.Bone;
  hips: THREE.Bone;
  spine: THREE.Bone;
  chest: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  leftShoulder: THREE.Bone;
  leftUpperArm: THREE.Bone;
  leftLowerArm: THREE.Bone;
  leftHand: THREE.Bone;
  rightShoulder: THREE.Bone;
  rightUpperArm: THREE.Bone;
  rightLowerArm: THREE.Bone;
  rightHand: THREE.Bone;
  leftUpperLeg: THREE.Bone;
  leftLowerLeg: THREE.Bone;
  leftFoot: THREE.Bone;
  rightUpperLeg: THREE.Bone;
  rightLowerLeg: THREE.Bone;
  rightFoot: THREE.Bone;
}

export interface SkeletonAdaptation {
  skeleton?: HumanoidSkeleton;
  missing: HumanoidBoneName[];
}

export interface SkeletonAdapter {
  readonly id: string;
  adapt(root: THREE.Object3D, boneMap: Record<HumanoidBoneName, string>): SkeletonAdaptation;
}

export class QuaterniusSkeletonAdapter implements SkeletonAdapter {
  readonly id: string = "quaternius";

  adapt(root: THREE.Object3D, boneMap: Record<HumanoidBoneName, string>): SkeletonAdaptation {
    const byName = new Map<string, THREE.Bone>();
    root.traverse((node) => { if (node instanceof THREE.Bone) byName.set(node.name, node); });
    const missing = HUMANOID_BONES.filter((name) => !byName.has(boneMap[name]));
    if (missing.length) return { missing };
    const skeleton = Object.fromEntries(
      HUMANOID_BONES.map((name) => [name, byName.get(boneMap[name])!]),
    ) as unknown as HumanoidSkeleton;
    return { skeleton, missing: [] };
  }
}

export class Standard1122SkeletonAdapter extends QuaterniusSkeletonAdapter {
  override readonly id = "1122";
}

export function createSkeletonAdapter(id: "quaternius" | "1122"): SkeletonAdapter {
  return id === "quaternius" ? new QuaterniusSkeletonAdapter() : new Standard1122SkeletonAdapter();
}
