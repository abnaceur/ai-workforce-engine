import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export interface ProceduralAvatar {
  root: THREE.Group;
  joints: Record<string, THREE.Object3D>;
  face: {
    leftEye: THREE.Object3D;
    rightEye: THREE.Object3D;
    mouth: THREE.Mesh;
    leftBrow: THREE.Mesh;
    rightBrow: THREE.Mesh;
  };
}

const COLORS = {
  skin: 0xb9785e,
  skinLight: 0xc98b70,
  hair: 0x171414,
  beard: 0x302624,
  navy: 0x111b31,
  navyLight: 0x1d2a45,
  black: 0x101114,
  trouser: 0x17191f,
  white: 0xeeeeec,
  sole: 0xd8dadd,
  eyeWhite: 0xe8ded5,
  iris: 0x3b2419,
  mouth: 0x6e3835,
  silver: 0xbfc4cb,
} as const;

const material = (color: number, roughness = 0.72, metalness = 0.03) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function mesh(geometry: THREE.BufferGeometry, color: number, roughness?: number, metalness?: number): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material(color, roughness, metalness));
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

function roundedBox(width: number, height: number, depth: number, radius: number, color: number): THREE.Mesh {
  return mesh(new RoundedBoxGeometry(width, height, depth, 4, radius), color);
}

function tailoredTorso(topWidth: number, bottomWidth: number, height: number, depth: number, color: number): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-bottomWidth / 2, -height / 2);
  shape.lineTo(bottomWidth / 2, -height / 2);
  shape.lineTo(topWidth / 2, height / 2);
  shape.lineTo(-topWidth / 2, height / 2);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.018,
    bevelThickness: 0.012,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -depth / 2);
  return mesh(geometry, color);
}

function limb(topRadius: number, bottomRadius: number, length: number, color: number): THREE.Mesh {
  const result = mesh(new THREE.CapsuleGeometry(1, Math.max(0.01, length / topRadius - 2), 7, 14), color);
  const averageRadius = (topRadius + bottomRadius) / 2;
  result.scale.set(averageRadius, topRadius, averageRadius);
  result.position.y = -length / 2;
  return result;
}

function triangle(width: number, height: number, color: number): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(0, height / 2);
  shape.lineTo(-width / 2, -height / 2);
  shape.lineTo(width / 2, -height / 2);
  shape.closePath();
  return mesh(new THREE.ShapeGeometry(shape), color);
}

function makeEye(): THREE.Group {
  const eye = new THREE.Group();
  const white = mesh(new THREE.SphereGeometry(0.023, 16, 10), COLORS.eyeWhite);
  white.scale.set(1.28, 0.72, 0.42);
  const iris = mesh(new THREE.SphereGeometry(0.0105, 12, 8), COLORS.iris, 0.45);
  iris.position.z = 0.019;
  const pupil = mesh(new THREE.SphereGeometry(0.0048, 10, 6), 0x080706, 0.4);
  pupil.position.z = 0.027;
  const glint = mesh(new THREE.SphereGeometry(0.0018, 6, 4), COLORS.white, 0.25);
  glint.position.set(-0.0025, 0.003, 0.031);
  eye.add(white, iris, pupil, glint);
  return eye;
}

function addHair(head: THREE.Object3D): void {
  const cap = mesh(new THREE.SphereGeometry(0.158, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.32), COLORS.hair, 0.82);
  cap.scale.set(0.9, 1.08, 0.92);
  cap.position.set(0, 0.012, -0.012);
  head.add(cap);

  const curls: Array<[number, number, number, number]> = [
    [-0.105, 0.125, 0.058, 0.048], [-0.065, 0.148, 0.07, 0.052], [-0.018, 0.154, 0.072, 0.052],
    [0.03, 0.146, 0.068, 0.049], [0.076, 0.124, 0.058, 0.044], [-0.125, 0.086, 0.047, 0.041],
    [-0.078, 0.108, 0.112, 0.046], [-0.025, 0.118, 0.12, 0.043], [0.025, 0.112, 0.118, 0.041],
    [0.072, 0.096, 0.105, 0.039], [-0.112, 0.057, 0.118, 0.038],
  ];
  curls.forEach(([x, y, z, radius], index) => {
    const curl = mesh(new THREE.SphereGeometry(radius, 12, 8), index % 3 === 0 ? 0x242020 : COLORS.hair, 0.9);
    curl.scale.set(1.15, 0.75, 0.75);
    curl.rotation.z = index % 2 ? 0.35 : -0.28;
    curl.position.set(x, y, z);
    head.add(curl);
  });
}

function addBeard(head: THREE.Object3D): void {
  const beard = mesh(
    new THREE.SphereGeometry(0.159, 28, 12, 0, Math.PI * 2, Math.PI * 0.64, Math.PI * 0.31),
    COLORS.beard,
    0.98,
  );
  beard.scale.set(0.87, 1.08, 0.89);
  beard.position.z = 0.002;
  head.add(beard);
  const leftSideburn = roundedBox(0.026, 0.074, 0.014, 0.009, COLORS.beard);
  const rightSideburn = leftSideburn.clone();
  leftSideburn.position.set(-0.127, -0.028, 0.057);
  rightSideburn.position.set(0.127, -0.028, 0.057);
  leftSideburn.rotation.z = -0.18;
  rightSideburn.rotation.z = 0.18;
  head.add(leftSideburn, rightSideburn);
  const moustacheLeft = roundedBox(0.052, 0.014, 0.008, 0.006, COLORS.beard);
  const moustacheRight = moustacheLeft.clone();
  moustacheLeft.position.set(-0.026, -0.054, 0.143);
  moustacheRight.position.set(0.026, -0.054, 0.143);
  moustacheLeft.rotation.z = -0.14;
  moustacheRight.rotation.z = 0.14;
  head.add(moustacheLeft, moustacheRight);
}

function addBrandPin(parent: THREE.Object3D): void {
  const pin = new THREE.Group();
  const barGeometry = new THREE.BoxGeometry(0.006, 0.026, 0.004);
  for (let index = 0; index < 4; index += 1) {
    const bar = mesh(barGeometry, COLORS.silver, 0.28, 0.45);
    bar.position.x = index * 0.008;
    pin.add(bar);
  }
  pin.scale.setScalar(0.72);
  pin.position.set(0.132, 0.095, 0.122);
  parent.add(pin);
}

export function createProceduralMounir(): ProceduralAvatar {
  const root = new THREE.Group();
  root.name = "MounirProceduralDesign";
  const joints: Record<string, THREE.Object3D> = {};

  const joint = (name: string, parent: THREE.Object3D, position: [number, number, number]) => {
    const node = new THREE.Group();
    node.name = name;
    node.position.set(...position);
    parent.add(node);
    joints[name] = node;
    return node;
  };

  // 178 cm, fit professional proportions from the supplied character sheet.
  const hips = joint("Hips", root, [0, 0.91, 0]);
  const pelvis = roundedBox(0.32, 0.19, 0.2, 0.055, COLORS.trouser);
  pelvis.position.y = -0.015;
  hips.add(pelvis);
  const belt = mesh(new THREE.BoxGeometry(0.325, 0.028, 0.205), COLORS.black);
  belt.position.y = 0.073;
  hips.add(belt);
  const buckle = roundedBox(0.038, 0.024, 0.008, 0.005, COLORS.silver);
  buckle.position.set(0, 0.073, 0.106);
  hips.add(buckle);

  const spine = joint("Spine", hips, [0, 0.1, 0]);
  const spine1 = joint("Spine1", spine, [0, 0.13, 0]);
  const spine2 = joint("Spine2", spine1, [0, 0.14, 0]);

  const jacket = tailoredTorso(0.49, 0.39, 0.5, 0.22, COLORS.navy);
  jacket.position.y = -0.07;
  jacket.scale.x = 1.02;
  spine2.add(jacket);

  const turtleneck = roundedBox(0.178, 0.39, 0.034, 0.018, COLORS.black);
  turtleneck.position.set(0, -0.012, 0.117);
  spine2.add(turtleneck);
  const collar = mesh(new THREE.CylinderGeometry(0.079, 0.087, 0.10, 20), COLORS.black);
  collar.position.set(0, 0.229, 0.004);
  spine2.add(collar);

  const leftLapel = triangle(0.092, 0.265, COLORS.navyLight);
  const rightLapel = triangle(0.092, 0.265, COLORS.navyLight);
  leftLapel.position.set(-0.072, 0.09, 0.137);
  rightLapel.position.set(0.072, 0.09, 0.137);
  leftLapel.rotation.z = -0.24;
  rightLapel.rotation.z = 0.24;
  spine2.add(leftLapel, rightLapel);

  const jacketButton = mesh(new THREE.SphereGeometry(0.011, 10, 8), 0x29334a, 0.4);
  jacketButton.position.set(-0.028, -0.18, 0.12);
  spine2.add(jacketButton);
  const pocketSquare = roundedBox(0.083, 0.017, 0.006, 0.003, COLORS.white);
  pocketSquare.position.set(0.137, 0.09, 0.124);
  pocketSquare.rotation.z = 0.08;
  spine2.add(pocketSquare);
  addBrandPin(spine2);

  const neck = joint("Neck", spine2, [0, 0.26, 0]);
  const neckMesh = mesh(new THREE.CylinderGeometry(0.067, 0.077, 0.12, 18), COLORS.skin);
  neck.add(neckMesh);
  const head = joint("Head", neck, [0, 0.125, 0]);
  const headMesh = mesh(new THREE.SphereGeometry(0.157, 28, 20), COLORS.skinLight, 0.78);
  headMesh.scale.set(0.86, 1.12, 0.9);
  head.add(headMesh);
  const leftEar = mesh(new THREE.SphereGeometry(0.027, 12, 8), COLORS.skin);
  const rightEar = leftEar.clone();
  leftEar.scale.set(0.52, 1, 0.5);
  rightEar.scale.copy(leftEar.scale);
  leftEar.position.set(-0.14, -0.005, 0);
  rightEar.position.set(0.14, -0.005, 0);
  head.add(leftEar, rightEar);

  addHair(head);
  addBeard(head);
  const nose = mesh(new THREE.ConeGeometry(0.018, 0.052, 12), COLORS.skin, 0.82);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.008, 0.151);
  head.add(nose);

  const leftEye = makeEye();
  const rightEye = makeEye();
  leftEye.scale.setScalar(0.8);
  rightEye.scale.setScalar(0.8);
  leftEye.position.set(-0.052, 0.035, 0.137);
  rightEye.position.set(0.052, 0.035, 0.137);
  head.add(leftEye, rightEye);

  const mouth = mesh(new THREE.CapsuleGeometry(0.0065, 0.052, 3, 10), COLORS.mouth, 0.72);
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, -0.078, 0.148);
  mouth.scale.set(1, 0.42, 0.42);
  head.add(mouth);
  const browGeometry = new RoundedBoxGeometry(0.052, 0.009, 0.009, 2, 0.004);
  const leftBrow = mesh(browGeometry, COLORS.hair);
  const rightBrow = mesh(browGeometry, COLORS.hair);
  leftBrow.position.set(-0.055, 0.077, 0.143);
  rightBrow.position.set(0.055, 0.077, 0.143);
  leftBrow.rotation.z = -0.06;
  rightBrow.rotation.z = 0.06;
  head.add(leftBrow, rightBrow);

  const addArm = (side: "Left" | "Right", sign: number) => {
    const shoulder = joint(`${side}Shoulder`, spine2, [sign * 0.245, 0.145, 0]);
    const shoulderPad = mesh(new THREE.SphereGeometry(0.074, 16, 10), COLORS.navy);
    shoulderPad.scale.set(0.88, 0.68, 1.02);
    shoulder.add(shoulderPad);
    const arm = joint(`${side}Arm`, shoulder, [sign * 0.018, -0.025, 0]);
    arm.add(limb(0.064, 0.055, 0.3, COLORS.navy));
    const forearm = joint(`${side}ForeArm`, arm, [0, -0.292, 0]);
    forearm.add(limb(0.055, 0.045, 0.27, COLORS.navy));
    const cuff = mesh(new THREE.CylinderGeometry(0.048, 0.046, 0.035, 14), COLORS.black);
    cuff.position.y = -0.262;
    forearm.add(cuff);
    const hand = joint(`${side}Hand`, forearm, [0, -0.285, 0]);
    const palm = mesh(new THREE.CapsuleGeometry(0.038, 0.047, 6, 12), COLORS.skin);
    palm.scale.set(0.82, 1, 0.56);
    palm.position.y = -0.055;
    hand.add(palm);
    const thumb = mesh(new THREE.CapsuleGeometry(0.012, 0.034, 4, 8), COLORS.skin);
    thumb.scale.set(0.9, 1, 0.8);
    thumb.position.set(-sign * 0.032, -0.042, 0.006);
    thumb.rotation.z = sign * 0.58;
    hand.add(thumb);
    if (side === "Left") {
      const watch = mesh(new THREE.TorusGeometry(0.043, 0.008, 8, 18), COLORS.silver, 0.3, 0.75);
      watch.rotation.x = Math.PI / 2;
      watch.position.y = 0.005;
      hand.add(watch);
      const watchFace = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.009, 14), 0x25262a, 0.25, 0.55);
      watchFace.rotation.x = Math.PI / 2;
      watchFace.position.set(0, 0.005, 0.043);
      hand.add(watchFace);
    }
  };
  addArm("Left", -1);
  addArm("Right", 1);

  const addLeg = (side: "Left" | "Right", sign: number) => {
    const upper = joint(`${side}UpLeg`, hips, [sign * 0.095, -0.075, 0]);
    upper.add(limb(0.082, 0.068, 0.41, COLORS.trouser));
    const lower = joint(`${side}Leg`, upper, [0, -0.405, 0]);
    lower.add(limb(0.069, 0.052, 0.41, COLORS.trouser));
    const foot = joint(`${side}Foot`, lower, [0, -0.395, 0.035]);
    const shoe = roundedBox(0.14, 0.09, 0.25, 0.038, COLORS.white);
    shoe.position.set(0, -0.035, 0.075);
    foot.add(shoe);
    const sole = roundedBox(0.145, 0.025, 0.26, 0.009, COLORS.sole);
    sole.position.set(0, -0.077, 0.075);
    foot.add(sole);
    for (let index = -1; index <= 1; index += 1) {
      const lace = mesh(new THREE.BoxGeometry(0.08, 0.004, 0.008), COLORS.sole);
      lace.position.set(0, 0.007, 0.055 + index * 0.022);
      shoe.add(lace);
    }
  };
  addLeg("Left", -1);
  addLeg("Right", 1);

  return { root, joints, face: { leftEye, rightEye, mouth, leftBrow, rightBrow } };
}
