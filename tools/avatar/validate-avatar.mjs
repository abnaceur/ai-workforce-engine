import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const root = resolve(import.meta.dirname, "../..");
const avatarId = process.argv[2] ?? "mounir";
const avatarRoot = resolve(root, "assets/avatars", avatarId);
const manifest = JSON.parse(
  await readFile(resolve(avatarRoot, "manifest.json"), "utf8"),
);
const wardrobe = JSON.parse(
  await readFile(resolve(avatarRoot, "outfits/manifest.json"), "utf8"),
);
const outfitId = wardrobe.default;
const outfit = outfitId ? wardrobe.outfits[outfitId] : undefined;
const modelReference = outfit?.characterModel ?? manifest.model.path;
const modelPath = resolve(
  root,
  modelReference.replace(/^\/avatars\//, "assets/avatars/"),
);
const checks = [];
const check = (label, pass, detail = "") =>
  checks.push({ label, pass: Boolean(pass), detail });

const document = await new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .read(modelPath);
const gltf = document.getRoot();
const nodes = gltf.listNodes();
const nodeNames = new Set(nodes.map((node) => node.getName()));
const meshes = gltf.listMeshes();
const skins = gltf.listSkins();
const animations = gltf.listAnimations();
const materials = gltf.listMaterials();
const textures = gltf.listTextures();
let triangles = 0;
let vertices = 0;
let finite = true;
for (const mesh of meshes) {
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute("POSITION");
    vertices += position?.getCount() ?? 0;
    triangles += Math.floor(
      (primitive.getIndices()?.getCount() ?? position?.getCount() ?? 0) / 3,
    );
    for (const accessor of [
      position,
      primitive.getAttribute("NORMAL"),
      primitive.getAttribute("JOINTS_0"),
      primitive.getAttribute("WEIGHTS_0"),
    ]) {
      const values = accessor?.getArray();
      if (values && !Array.from(values).every(Number.isFinite)) finite = false;
    }
  }
}

const requiredBones = Object.values(manifest.skeleton.boneMap);
const missingBones = requiredBones.filter((name) => !nodeNames.has(name));
const skinJointNames = new Set(
  skins.flatMap((skin) => skin.listJoints().map((joint) => joint.getName())),
);
const modelStats = await stat(modelPath);

check("GLB readable", meshes.length > 0, `${meshes.length} meshes`);
check(
  "canonical skin bindings",
  skins.length > 0 && requiredBones.every((name) => skinJointNames.has(name)),
  `${skins.length} skins`,
);
check("required bones", missingBones.length === 0, missingBones.join(", "));
check(
  "licensed active outfit",
  outfit?.active === true && ["MIT", "CC0-1.0"].includes(outfit.license),
  `${outfitId ?? "none"} ${outfit?.license ?? "unlicensed"}`,
);
check(
  "default outfit consistency",
  manifest.defaultOutfit === outfitId,
  manifest.defaultOutfit ?? "none",
);
const materialNames = new Set(materials.map((material) => material.getName()));
if (avatarId === "mrh-raouf") {
  check(
    "complete MrH Raouf character",
    nodeNames.has("MrH_Raouf_Black_Embroidered"),
    "Raouf-inspired bearded character",
  );
  check(
    "black embroidered garment materials",
    materialNames.has("MrH_Raouf_Black_Garment") &&
      materialNames.has("MrH_Raouf_Silver_Embroidery") &&
      materialNames.has("m022_head"),
    "black garment, silver embroidery, and facial material",
  );
} else if (avatarId === "maghreb-1122") {
  check(
    "complete Maghreb 1122 character",
    nodeNames.has("Maghreb_1122_Black_Tshirt") &&
      nodeNames.has("Maghreb_1122_Head"),
    "bearded Maghrebi head and short-sleeve body",
  );
  check(
    "black 1122 T-shirt materials",
    materialNames.has("Mounir_1122_Black_Tshirt") &&
      materialNames.has("Mounir_1122_Logo_White") &&
      materialNames.has("Maghreb_1122_Olive_Skin"),
    "black shirt, white 1122 mark, and olive skin",
  );
} else if (avatarId === "mounir") {
  check(
    "complete white-thobe character",
    nodeNames.has("Moneer_White_Thobe"),
    "authored white thobe and keffiyeh",
  );
  check(
    "white-thobe materials",
    materialNames.has("m251_body") &&
      materialNames.has("m251_head") &&
      materialNames.has("m251_keffiyeh"),
    "body, head, and keffiyeh materials",
  );
} else {
  check(
    "complete catalog character",
    meshes.length > 0 && skins.length > 0,
    `${meshes.length} mesh(es), ${skins.length} skin(s)`,
  );
  check(
    "facial performance mesh",
    meshes.some((mesh) => mesh.listPrimitives().some((primitive) => primitive.listTargets().length >= 20)),
    "native morph targets",
  );
}
check(
  "clothing-ready profile",
  manifest.clothing?.profile === "1122-clothing-v1" &&
    manifest.clothing?.singleArmature === true,
  manifest.clothing?.profile,
);
check(
  "future clothing slots",
  ["upper-body", "lower-body", "feet"].every((slot) =>
    manifest.clothing?.slots?.includes(slot),
  ),
  manifest.clothing?.slots?.join(", "),
);
check(
  "skin weights",
  meshes.some((mesh) =>
    mesh
      .listPrimitives()
      .some((primitive) => primitive.getAttribute("WEIGHTS_0")),
  ),
  "WEIGHTS_0",
);
check(
  "finite transforms and attributes",
  finite &&
    nodes.every((node) =>
      [
        ...node.getTranslation(),
        ...node.getRotation(),
        ...node.getScale(),
      ].every(Number.isFinite),
    ),
);
check(
  "materials",
  materials.length > 0 && materials.length < 10,
  `${materials.length}`,
);
check(
  "embedded textures",
  textures.length > 0 &&
    textures.every((texture) => texture.getImage()?.byteLength),
  `${textures.length}`,
);
check(
  "geometry budget",
  triangles < 100_000,
  `${triangles.toLocaleString()} triangles`,
);
check(
  "model size budget",
  modelStats.size < 20 * 1024 * 1024,
  `${(modelStats.size / 1024 / 1024).toFixed(2)} MiB`,
);
check(
  "animation bindings",
  animations.length >= 8 &&
    animations.every((animation) =>
      animation.listChannels().every((channel) => channel.getTargetNode()),
    ),
  `${animations.length} clips`,
);

for (const result of checks) {
  console.log(
    `${result.pass ? "✓" : "✗"} ${result.label}${result.detail ? ` — ${result.detail}` : ""}`,
  );
}
const failures = checks.filter((result) => !result.pass);
console.log(
  `\n${avatarId.toUpperCase()} AVATAR: ${failures.length ? "FAIL" : "PASS"}`,
);
console.log(
  `Meshes ${meshes.length} | Vertices ${vertices.toLocaleString()} | Triangles ${triangles.toLocaleString()} | Clips ${animations.length}`,
);
if (failures.length) process.exitCode = 1;
