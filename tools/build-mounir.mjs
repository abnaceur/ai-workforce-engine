import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { copyToDocument, createDefaultPropertyResolver, dedup, prune, unpartition } from "@gltf-transform/functions";

const repositoryRoot = resolve(import.meta.dirname, "..");
const assetRoot = join(repositoryRoot, "assets/avatars/mounir");
const originalRoot = join(assetRoot, "source/quaternius/original");
const baseArchive = join(originalRoot, "Universal Base Characters[Standard].zip");
const animationArchive = join(originalRoot, "Universal Animation Library[Standard].zip");
const productionFile = join(assetRoot, "production/mounir-v0.glb");
const baseFile = join(assetRoot, "base/mounir-base.glb");
const workRoot = mkdtempSync(join(tmpdir(), "mounir-v0-"));

const REQUIRED_CLIPS = [
  "Idle_Loop", "Idle_Talking_Loop", "Interact", "Walk_Formal_Loop",
  "Sitting_Enter", "Sitting_Idle_Loop", "Sitting_Talking_Loop", "Sitting_Exit",
];

function assertFile(path) {
  if (!existsSync(path)) throw new Error(`Missing source archive: ${path}`);
}

function extract(pattern, archive, destination) {
  execFileSync("unzip", ["-jo", archive, pattern, "-d", destination], { stdio: "pipe" });
}

function extractToFile(pattern, archive, destination) {
  const contents = execFileSync("unzip", ["-p", archive, pattern], { maxBuffer: 32 * 1024 * 1024 });
  writeFileSync(destination, contents);
}

try {
  assertFile(baseArchive);
  assertFile(animationArchive);
  extract("*/Base Characters/Godot - UE/*", baseArchive, workRoot);
  extract("*/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)/*", baseArchive, workRoot);
  extractToFile("*/Textures/T_Superhero_Male_Ligh.png", baseArchive, join(workRoot, "T_Superhero_Male_Light.png"));
  extractToFile("*/Unreal-Godot/UAL1_Standard.glb", animationArchive, join(workRoot, "UAL1_Standard.glb"));

  // The Standard archive has two glTF image URIs whose filenames differ from the ZIP entries.
  copyFileSync(join(workRoot, "T_Hair_1_Normal.png"), join(workRoot, "T_Hair_1_Normal_png.png"));
  copyFileSync(join(workRoot, "T_Eye_Normal.png"), join(workRoot, "T_Eye_Normal_png.png"));

  // Blend only working copies of the official textures toward the Mounir reference complexion.
  execFileSync("convert", [
    join(workRoot, "T_Superhero_Male_Light.png"),
    join(workRoot, "T_Superhero_Male_Dark.png"),
    "-define", "compose:args=58,42", "-compose", "blend", "-composite",
    join(workRoot, "T_Superhero_Male_Dark.png"),
  ]);

  // Keep the browser asset within the 1K texture target without changing originals.
  for (const texture of [
    "T_Hair_1_Normal_png.png", "T_Hair_1_BaseColor.png", "T_Eye_Normal_png.png",
    "T_Eye_Brown.png", "T_Superhero_Male_Normal.png", "T_Superhero_Male_Dark.png",
    "T_Superhero_Male_Roughness.png",
  ]) {
    const texturePath = join(workRoot, texture);
    if (existsSync(texturePath)) execFileSync("convert", [texturePath, "-resize", "1024x1024>", texturePath]);
  }

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const base = await io.read(join(workRoot, "Superhero_Male_FullBody.gltf"));
  const library = await io.read(join(workRoot, "UAL1_Standard.glb"));
  const baseNodes = new Map(base.getRoot().listNodes().map((node) => [node.getName(), node]));
  const availableAnimations = new Map(library.getRoot().listAnimations().map((animation) => [animation.getName(), animation]));
  const missing = REQUIRED_CLIPS.filter((name) => !availableAnimations.has(name));
  if (missing.length) throw new Error(`Required Quaternius clips are missing: ${missing.join(", ")}`);

  const armature = baseNodes.get("Armature");
  if (!armature) throw new Error("Base character has no Armature node");

  for (const [file, nodeName] of [["Hair_SimpleParted.gltf", "Hair_SimpleParted"], ["Hair_Beard.gltf", "Hair_Beard"]]) {
    const accessoryDocument = await io.read(join(workRoot, file));
    const accessoryNode = accessoryDocument.getRoot().listNodes().find((node) => node.getName() === nodeName);
    if (!accessoryNode?.getSkin()) throw new Error(`Accessory '${nodeName}' has no rigged mesh`);
    const nodesBeforeCopy = new Set(base.getRoot().listNodes());
    const accessoryResolver = createDefaultPropertyResolver(base, accessoryDocument);
    const copiedNode = copyToDocument(base, accessoryDocument, [accessoryNode], accessoryResolver).get(accessoryNode);
    const copiedSkin = copiedNode.getSkin();
    if (!copiedSkin) throw new Error(`Copied accessory '${nodeName}' lost its skin`);
    const copiedJoints = copiedSkin.listJoints();
    copiedJoints.forEach((joint) => copiedSkin.removeJoint(joint));
    for (const joint of accessoryNode.getSkin().listJoints()) {
      const target = baseNodes.get(joint.getName());
      if (!target) throw new Error(`Accessory '${nodeName}' targets unmapped bone '${joint.getName()}'`);
      copiedSkin.addJoint(target);
    }
    armature.addChild(copiedNode);
    for (const node of base.getRoot().listNodes()) if (!nodesBeforeCopy.has(node) && node !== copiedNode) node.dispose();
  }

  const originalNodes = new Set(base.getRoot().listNodes());

  const resolver = createDefaultPropertyResolver(base, library);
  for (const name of REQUIRED_CLIPS) {
    const sourceAnimation = availableAnimations.get(name);
    const copied = copyToDocument(base, library, [sourceAnimation], resolver).get(sourceAnimation);
    copied.setName(name).setExtras({ provider: "Quaternius", source: "Universal Animation Library" });
    for (const channel of copied.listChannels()) {
      const sourceTarget = channel.getTargetNode();
      const target = sourceTarget ? baseNodes.get(sourceTarget.getName()) : undefined;
      if (!target) throw new Error(`Animation '${name}' targets unmapped bone '${sourceTarget?.getName() ?? "unknown"}'`);
      channel.setTargetNode(target);
    }
  }

  // Remove copied library mannequin nodes after channels have been retargeted.
  for (const node of base.getRoot().listNodes()) if (!originalNodes.has(node)) node.dispose();

  const normalizedScale = 1.8 / 1.82918;
  armature.setScale([normalizedScale, normalizedScale, normalizedScale]);

  for (const hair of base.getRoot().listMaterials().filter((material) => material.getName() === "MI_Hair_1")) {
    hair.setBaseColorFactor([0.1, 0.06, 0.045, 1]).setRoughnessFactor(0.84);
  }
  base.getRoot().setExtras({
    avatarId: "mounir",
    avatarVersion: "0.1",
    rig: "1122-humanoid-v1",
    source: "Quaternius Universal Base Characters (CC0)",
  });

  await base.transform(dedup(), prune(), unpartition());
  mkdirSync(join(assetRoot, "production"), { recursive: true });
  mkdirSync(join(assetRoot, "base"), { recursive: true });
  const binary = await io.writeBinary(base);
  writeFileSync(productionFile, binary);
  writeFileSync(baseFile, binary);
  console.log(`Built ${productionFile}`);
  console.log(`Included clips: ${REQUIRED_CLIPS.join(", ")}`);
} finally {
  rmSync(workRoot, { recursive: true, force: true });
}
