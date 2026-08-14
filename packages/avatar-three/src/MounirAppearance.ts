import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { HumanoidSkeleton } from "./SkeletonAdapter.js";

const NAVY = 0x111b31;
const NAVY_LIGHT = 0x1d2a45;
const BLACK = 0x111215;
const TROUSER = 0x181a20;
const WHITE = 0xf0f0ee;
const HAIR = 0x17110f;

function material(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.76, metalness: 0.02 });
}

function mesh(geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material(color));
  result.castShadow = true;
  result.receiveShadow = true;
  result.userData.mounirAppearance = true;
  return result;
}

function capsule(radius: number, length: number, color: number): THREE.Mesh {
  const result = mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 6, 12), color);
  result.position.y = length / 2;
  return result;
}

function addLimb(bone: THREE.Bone, radius: number, length: number, color: number): void {
  bone.add(capsule(radius, length, color));
}

function addShoulder(bone: THREE.Bone): void {
  const shoulder = mesh(new THREE.SphereGeometry(0.092, 16, 12), NAVY);
  shoulder.scale.set(1.05, 1.15, 1.05);
  shoulder.position.y = 0.035;
  bone.add(shoulder);
}

/**
 * V0 clothing is a non-destructive runtime layer attached to Quaternius bones.
 * The source mesh and skin weights remain untouched and can be replaced later by a Blender export.
 */
export function attachMounirV0Appearance(skeleton: HumanoidSkeleton): void {
  const jacket = mesh(new RoundedBoxGeometry(0.57, 0.62, 0.265, 5, 0.07), NAVY);
  jacket.position.set(0, -0.13, 0.005);
  skeleton.chest.add(jacket);

  const shirt = mesh(new RoundedBoxGeometry(0.22, 0.49, 0.032, 3, 0.012), BLACK);
  shirt.position.set(0, -0.11, 0.145);
  skeleton.chest.add(shirt);
  const collar = mesh(new THREE.CylinderGeometry(0.078, 0.084, 0.085, 18), BLACK);
  collar.position.set(0, 0.18, 0.015);
  skeleton.chest.add(collar);

  const lapelGeometry = new THREE.BufferGeometry();
  lapelGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0.16, 0, -0.085, -0.12, 0, 0.015, -0.06, 0,
  ], 3));
  lapelGeometry.setIndex([0, 1, 2]);
  lapelGeometry.computeVertexNormals();
  const leftLapel = mesh(lapelGeometry, NAVY_LIGHT);
  const rightLapel = leftLapel.clone();
  leftLapel.scale.setScalar(0.78);
  leftLapel.position.set(-0.045, -0.01, 0.153);
  rightLapel.scale.x = -1;
  rightLapel.scale.multiplyScalar(0.78);
  rightLapel.position.set(0.045, -0.01, 0.153);
  skeleton.chest.add(leftLapel, rightLapel);

  const pocketSquare = mesh(new RoundedBoxGeometry(0.075, 0.014, 0.006, 2, 0.003), WHITE);
  pocketSquare.position.set(0.135, 0.07, 0.123);
  pocketSquare.rotation.z = 0.08;
  skeleton.chest.add(pocketSquare);

  addShoulder(skeleton.leftUpperArm);
  addShoulder(skeleton.rightUpperArm);
  addLimb(skeleton.leftUpperArm, 0.083, 0.27, NAVY);
  addLimb(skeleton.rightUpperArm, 0.083, 0.27, NAVY);
  addLimb(skeleton.leftLowerArm, 0.071, 0.245, NAVY);
  addLimb(skeleton.rightLowerArm, 0.071, 0.245, NAVY);

  const waistband = mesh(new RoundedBoxGeometry(0.39, 0.2, 0.25, 4, 0.06), TROUSER);
  waistband.position.set(0, 0.095, 0);
  skeleton.hips.add(waistband);
  addLimb(skeleton.leftUpperLeg, 0.132, 0.46, TROUSER);
  addLimb(skeleton.rightUpperLeg, 0.132, 0.46, TROUSER);
  addLimb(skeleton.leftLowerLeg, 0.105, 0.46, TROUSER);
  addLimb(skeleton.rightLowerLeg, 0.105, 0.46, TROUSER);

  for (const foot of [skeleton.leftFoot, skeleton.rightFoot]) {
    const shoe = mesh(new RoundedBoxGeometry(0.17, 0.27, 0.115, 4, 0.038), WHITE);
    shoe.position.set(0, 0.105, 0.005);
    foot.add(shoe);
  }

  const hairCap = mesh(new THREE.SphereGeometry(0.145, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), HAIR);
  hairCap.scale.set(1, 0.92, 1.02);
  hairCap.position.set(0, 0.2, -0.002);
  skeleton.head.add(hairCap);
  for (const [x, y, z, scale] of [
    [-0.09, 0.225, 0.055, 0.052], [-0.03, 0.248, 0.065, 0.06], [0.035, 0.25, 0.06, 0.058], [0.095, 0.224, 0.045, 0.05],
  ] as const) {
    const curl = mesh(new THREE.SphereGeometry(scale, 12, 9), HAIR);
    curl.position.set(x, y, z);
    skeleton.head.add(curl);
  }
  const chin = mesh(new RoundedBoxGeometry(0.13, 0.055, 0.025, 4, 0.015), HAIR);
  chin.position.set(0, 0.055, 0.13);
  skeleton.head.add(chin);
  for (const side of [-1, 1]) {
    const beard = mesh(new THREE.CapsuleGeometry(0.014, 0.095, 4, 8), HAIR);
    beard.position.set(side * 0.062, 0.09, 0.118);
    beard.rotation.z = side * -0.38;
    skeleton.head.add(beard);
  }
}
