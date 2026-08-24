import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  parseAvatarManifest,
  parseAvatarOutfitManifest,
  parseThirdPartyAssetMetadata,
} from "../packages/avatar-protocol/src/index.ts";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const avatarRoot = resolve(repositoryRoot, "assets/avatars/mounir");
const rocketboxRoot = resolve(avatarRoot, "source/rocketbox");
const thirdPartyClothingRoot = resolve(repositoryRoot, "assets/clothing");
const clothingRoot = resolve(
  repositoryRoot,
  "assets/clothing/mounir-business-suit",
);
const metadataPath = resolve(clothingRoot, "metadata/asset.json");
const runtimePaths = [
  resolve(avatarRoot, "outfits/white-thobe/avatar.glb"),
  resolve(avatarRoot, "runtime/mounir.glb"),
];
const requiredMorphs = [
  "viseme_sil",
  "viseme_PP",
  "viseme_FF",
  "viseme_TH",
  "viseme_DD",
  "viseme_kk",
  "viseme_CH",
  "viseme_SS",
  "viseme_nn",
  "viseme_RR",
  "viseme_aa",
  "viseme_E",
  "viseme_ih",
  "viseme_oh",
  "viseme_ou",
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "jawOpen",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthFrownLeft",
  "mouthFrownRight",
  "browInnerUp",
];
const binaryExtensions = new Set([".blend", ".fbx", ".glb", ".obj"]);

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function json(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function sha256(path: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

async function validateProvenance(): Promise<void> {
  const metadata = parseThirdPartyAssetMetadata(await json(metadataPath));
  const original = resolve(dirname(metadataPath), metadata.originalFile);
  invariant(
    original.startsWith(clothingRoot),
    "Original asset path escapes the clothing directory",
  );
  invariant((await stat(original)).isFile(), "Original suit asset is missing");
  if (metadata.sha256)
    invariant(
      (await sha256(original)) === metadata.sha256,
      "Original suit hash does not match asset metadata",
    );

  for (const required of ["metadata/LICENSE", "metadata/SOURCE.md"])
    invariant(
      (await stat(resolve(clothingRoot, required))).isFile(),
      `Required provenance file is missing: ${required}`,
    );

  const entries = await readdir(clothingRoot, {
    recursive: true,
    withFileTypes: true,
  });
  const binaries = entries.filter(
    (entry) => entry.isFile() && binaryExtensions.has(extname(entry.name)),
  );
  invariant(
    binaries.length > 0,
    "Clothing directory has no source/runtime assets",
  );

  // Make missing provenance fail closed for every present/future third-party
  // clothing directory, not only Mounir's current outfit.
  const assetDirectories = await readdir(thirdPartyClothingRoot, {
    withFileTypes: true,
  });
  for (const directory of assetDirectories.filter((entry) =>
    entry.isDirectory(),
  )) {
    const root = resolve(thirdPartyClothingRoot, directory.name);
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    if (
      !files.some(
        (entry) => entry.isFile() && binaryExtensions.has(extname(entry.name)),
      )
    )
      continue;
    for (const required of [
      "metadata/asset.json",
      "metadata/LICENSE",
      "metadata/SOURCE.md",
    ])
      invariant(
        (await stat(resolve(root, required))).isFile(),
        `${directory.name} contains a binary asset without ${required}`,
      );
    parseThirdPartyAssetMetadata(
      await json(resolve(root, "metadata/asset.json")),
    );
  }

  for (const required of [
    "LICENSE.md",
    "SOURCE.md",
    "moneer-build-report.json",
  ])
    invariant(
      (await stat(resolve(rocketboxRoot, required))).isFile(),
      `RocketBox provenance is missing ${required}`,
    );
  const sourceNotes = await readFile(
    resolve(rocketboxRoot, "SOURCE.md"),
    "utf8",
  );
  invariant(
    sourceNotes.includes("0943055db6ec570bcef9f2c8b41c9e5467c808f9"),
    "RocketBox source is not commit-pinned",
  );
  const report = (await json(
    resolve(rocketboxRoot, "moneer-build-report.json"),
  )) as Record<string, unknown>;
  invariant(
    report.sourceCommit === "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
    "RocketBox build report has the wrong commit",
  );
  invariant(
    report.license === "MIT",
    "RocketBox build report has the wrong license",
  );
  invariant(
    report.sourceGeometryPreserved === true,
    "RocketBox build must preserve the source character geometry",
  );
  invariant(
    report.source === "Microsoft-Rocketbox/Male_Adult_21_facial",
    "RocketBox build report does not identify Male_Adult_21_facial",
  );
  invariant(
    Array.isArray(report.outfits) &&
      report.outfits.length === 1 &&
      report.outfits[0] === "white-thobe",
    "Moneer must expose only the white-thobe outfit",
  );
}

async function validateManifests(): Promise<void> {
  const manifest = parseAvatarManifest(
    await json(resolve(avatarRoot, "manifest.json")),
  );
  const wardrobe = parseAvatarOutfitManifest(
    await json(resolve(avatarRoot, "outfits/manifest.json")),
  );
  invariant(
    manifest.name === "Moneer" && manifest.defaultOutfit === "white-thobe",
    "Moneer white-thobe outfit is not the default",
  );
  invariant(
    wardrobe.default === "white-thobe",
    "Wardrobe white-thobe outfit is not the default",
  );
  invariant(
    Object.keys(wardrobe.outfits).length === 1 &&
      wardrobe.outfits["white-thobe"]?.enabled,
    "White-thobe must be the only enabled outfit",
  );
  invariant(
    wardrobe.outfits["white-thobe"]?.characterModel ===
      "/avatars/mounir/outfits/white-thobe/avatar.glb",
    "Wardrobe does not resolve the canonical white-thobe GLB",
  );
  invariant(
    manifest.capabilities.speech,
    "Moneer speech fallback was disabled",
  );
  invariant(
    manifest.capabilities.visemes &&
      manifest.capabilities.facialExpressions &&
      manifest.capabilities.eyeTracking,
    "Moneer's native facial capabilities are not enabled",
  );
  invariant(
    manifest.source.license === "MIT",
    "Moneer manifest must retain the RocketBox MIT license",
  );
  invariant(
    wardrobe.outfits["white-thobe"]?.license === "MIT",
    "White-thobe character must retain the RocketBox MIT license",
  );
}

async function validateGlb(path: string): Promise<Record<string, number>> {
  const started = performance.now();
  const document = await new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .read(path);
  const loadMs = performance.now() - started;
  const root = document.getRoot();
  const nodes = root.listNodes();
  const nodeNames = new Set(nodes.map((node) => node.getName()));
  const skins = root.listSkins();
  const meshes = root.listMeshes();
  const materials = root.listMaterials();
  const textures = root.listTextures();
  const animations = root.listAnimations();
  invariant(meshes.length > 0, "Runtime GLB has no meshes");
  invariant(
    skins.length === 1,
    `Runtime GLB must use one canonical skin, found ${skins.length}`,
  );
  invariant(
    nodeNames.has("Moneer_White_Thobe"),
    "Runtime GLB is missing the Moneer white-thobe character mesh",
  );
  const materialNames = new Set(
    materials.map((material) => material.getName()),
  );
  invariant(
    materialNames.has("m251_body") &&
      materialNames.has("m251_head") &&
      materialNames.has("m251_keffiyeh"),
    "Runtime GLB is missing a body, head, or keffiyeh material",
  );
  invariant(
    animations.length >= 12,
    "Runtime GLB lost required body animations",
  );
  const manifest = parseAvatarManifest(
    await json(resolve(avatarRoot, "manifest.json")),
  );
  const animationNames = new Set(
    animations.map((animation) => animation.getName()),
  );
  for (const clip of Object.values(manifest.animations.clipMap))
    invariant(
      animationNames.has(clip),
      `Runtime GLB is missing manifest animation ${clip}`,
    );
  for (const bone of Object.values(manifest.skeleton.boneMap))
    invariant(
      nodeNames.has(bone),
      `Runtime GLB is missing manifest bone ${bone}`,
    );
  invariant(
    animations.every((animation) =>
      animation.listChannels().every((channel) => channel.getTargetNode()),
    ),
    "Runtime GLB has an unbound animation channel",
  );
  invariant(
    nodes.every((node) =>
      [
        ...node.getTranslation(),
        ...node.getRotation(),
        ...node.getScale(),
      ].every(Number.isFinite),
    ),
    "Runtime GLB has a non-finite transform",
  );
  for (const joint of skins[0]?.listJoints() ?? [])
    invariant(
      joint
        .getScale()
        .every((value) => Number.isFinite(value) && Math.abs(value) > 1e-8),
      `Runtime GLB has a zero-scale bone: ${joint.getName()}`,
    );

  let triangles = 0;
  let vertices = 0;
  let weightedPrimitives = 0;
  let morphTargets = 0;
  const morphNames = new Set<string>();
  for (const mesh of meshes)
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute("POSITION");
      vertices += position?.getCount() ?? 0;
      triangles += Math.floor(
        (primitive.getIndices()?.getCount() ?? position?.getCount() ?? 0) / 3,
      );
      if (
        primitive.getAttribute("JOINTS_0") &&
        primitive.getAttribute("WEIGHTS_0")
      )
        weightedPrimitives += 1;
      morphTargets = Math.max(morphTargets, primitive.listTargets().length);
      const targetNames = mesh.getExtras().targetNames;
      if (Array.isArray(targetNames))
        for (const name of targetNames)
          if (typeof name === "string") morphNames.add(name);
      for (const accessor of [
        position,
        primitive.getAttribute("NORMAL"),
        primitive.getAttribute("JOINTS_0"),
        primitive.getAttribute("WEIGHTS_0"),
      ]) {
        const values = accessor?.getArray();
        invariant(
          !values || Array.from(values).every(Number.isFinite),
          "Runtime GLB has a non-finite mesh attribute",
        );
      }
    }
  invariant(weightedPrimitives >= 1, "Character skin weights are missing");
  invariant(
    morphTargets >= 67,
    `Runtime GLB has only ${morphTargets} facial morph targets`,
  );
  for (const morph of requiredMorphs)
    invariant(
      morphNames.has(morph),
      `Runtime GLB is missing facial morph ${morph}`,
    );
  invariant(
    triangles < 100_000,
    `Runtime GLB exceeds triangle budget: ${triangles}`,
  );
  invariant(
    materials.length < 10,
    `Runtime GLB exceeds material budget: ${materials.length}`,
  );
  let textureBytes = 0;
  for (const texture of textures) {
    const image = texture.getImage();
    const size = texture.getSize();
    invariant(
      image?.byteLength,
      `Texture ${texture.getName()} has no embedded image`,
    );
    invariant(
      size[0] <= 1024 && size[1] <= 1024,
      `Texture ${texture.getName()} exceeds 1024px`,
    );
    textureBytes += size[0] * size[1] * 4;
  }
  const fileBytes = (await stat(path)).size;
  invariant(fileBytes < 20 * 1024 * 1024, "Runtime GLB exceeds 20 MiB");
  return {
    meshes: meshes.length,
    vertices,
    triangles,
    materials: materials.length,
    textures: textures.length,
    textureBytes,
    animations: animations.length,
    morphTargets,
    fileBytes,
    loadMs: Math.round(loadMs),
  };
}

await validateProvenance();
await validateManifests();
const hashes = await Promise.all(runtimePaths.map(sha256));
invariant(
  new Set(hashes).size === 1,
  "Runtime GLB copies are not reproducibly identical",
);
const metrics = await validateGlb(runtimePaths[0]!);
console.log(
  JSON.stringify({ status: "PASS", sha256: hashes[0], ...metrics }, null, 2),
);
