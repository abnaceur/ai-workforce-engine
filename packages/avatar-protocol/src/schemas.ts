import {
  AVATAR_STATES,
  CAMERA_MODES,
  HUMANOID_BONES,
  type AvatarManifest,
  type AvatarOutfitManifest,
  type ThirdPartyAssetMetadata,
} from "./types.js";

export class ManifestValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid avatar manifest: ${issues.join(", ")}`);
    this.name = "ManifestValidationError";
  }
}

export function parseAvatarOutfitManifest(
  value: unknown,
): AvatarOutfitManifest {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ManifestValidationError(["outfit manifest must be an object"]);
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== "1.0")
    issues.push("outfit schemaVersion must be 1.0");
  const outfits = candidate.outfits;
  if (!outfits || typeof outfits !== "object" || Array.isArray(outfits))
    issues.push("outfits must be an object");
  const definitions =
    outfits && typeof outfits === "object" && !Array.isArray(outfits)
      ? (outfits as Record<string, unknown>)
      : {};
  const assetPath = /^\/avatars\/[a-z0-9][a-z0-9/_-]*\.glb$/;
  for (const [id, definition] of Object.entries(definitions)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 100)
      issues.push(`outfit id ${id} is invalid`);
    if (
      !definition ||
      typeof definition !== "object" ||
      Array.isArray(definition)
    ) {
      issues.push(`outfit ${id} must be an object`);
      continue;
    }
    const item = definition as Record<string, unknown>;
    if (item.id !== id) issues.push(`outfit ${id}.id must match its key`);
    if (
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.name.length > 200
    )
      issues.push(`outfit ${id}.name is invalid`);
    for (const path of ["model", "characterModel"] as const)
      if (typeof item[path] !== "string" || !assetPath.test(item[path]))
        issues.push(`outfit ${id}.${path} is invalid`);
    for (const field of ["type", "license", "source"] as const)
      if (
        typeof item[field] !== "string" ||
        !item[field].trim() ||
        item[field].length > 1_000
      )
        issues.push(`outfit ${id}.${field} is invalid`);
    if (typeof item.active !== "boolean")
      issues.push(`outfit ${id}.active is invalid`);
    if (typeof item.enabled !== "boolean" || item.enabled !== item.active)
      issues.push(`outfit ${id}.enabled must match active`);
  }
  if (candidate.default !== undefined) {
    if (
      typeof candidate.default !== "string" ||
      !definitions[candidate.default]
    )
      issues.push("default outfit is invalid");
    else if (
      (definitions[candidate.default] as { active?: unknown }).active !== true
    )
      issues.push("default outfit must be active");
  }
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as AvatarOutfitManifest;
}

const ACCEPTED_ASSET_LICENSES = new Set([
  "CC0-1.0",
  "CC-BY-4.0",
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
]);

export function parseThirdPartyAssetMetadata(
  value: unknown,
): ThirdPartyAssetMetadata {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ManifestValidationError(["asset metadata must be an object"]);
  const candidate = value as Record<string, unknown>;
  for (const field of [
    "name",
    "source",
    "originalFile",
    "license",
    "licenseUrl",
    "downloadedAt",
  ] as const)
    if (
      typeof candidate[field] !== "string" ||
      !candidate[field].trim() ||
      candidate[field].length > 2_000
    )
      issues.push(`${field} is required`);
  if (
    typeof candidate.author !== "undefined" &&
    (typeof candidate.author !== "string" || !candidate.author.trim())
  )
    issues.push("author is invalid");
  if (!ACCEPTED_ASSET_LICENSES.has(String(candidate.license)))
    issues.push("license is not accepted");
  for (const field of [
    "commercialUse",
    "modificationAllowed",
    "redistributionAllowed",
    "modified",
  ] as const)
    if (candidate[field] !== true) issues.push(`${field} must be true`);
  if (
    typeof candidate.source === "string" &&
    !candidate.source.startsWith("https://")
  )
    issues.push("source must use HTTPS");
  if (
    typeof candidate.licenseUrl === "string" &&
    !candidate.licenseUrl.startsWith("https://")
  )
    issues.push("licenseUrl must use HTTPS");
  if (
    typeof candidate.downloadedAt === "string" &&
    !/^\d{4}-\d{2}-\d{2}$/.test(candidate.downloadedAt)
  )
    issues.push("downloadedAt must be YYYY-MM-DD");
  if (
    candidate.modifications !== undefined &&
    (!Array.isArray(candidate.modifications) ||
      !candidate.modifications.length ||
      candidate.modifications.some(
        (entry) => typeof entry !== "string" || !entry.trim(),
      ))
  )
    issues.push("modifications must be a non-empty string array");
  if (
    candidate.sha256 !== undefined &&
    (typeof candidate.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(candidate.sha256))
  )
    issues.push("sha256 is invalid");
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as ThirdPartyAssetMetadata;
}

export function parseAvatarManifest(value: unknown): AvatarManifest {
  const issues: string[] = [];
  if (!value || typeof value !== "object")
    throw new ManifestValidationError(["manifest must be an object"]);
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== "1.0")
    issues.push("schemaVersion must be 1.0");
  for (const key of ["id", "name", "version", "workerRole"] as const) {
    if (typeof candidate[key] !== "string" || candidate[key].length === 0)
      issues.push(`${key} is required`);
  }
  const model = candidate.model as Record<string, unknown> | undefined;
  if (typeof model?.path !== "string" || !model.path)
    issues.push("model.path is required");
  if (model?.rig !== "1122-humanoid-v1")
    issues.push("model.rig must be 1122-humanoid-v1");
  const skeleton = candidate.skeleton as Record<string, unknown> | undefined;
  const boneMap = skeleton?.boneMap as Record<string, unknown> | undefined;
  if (skeleton?.adapter !== "quaternius" && skeleton?.adapter !== "1122")
    issues.push("skeleton.adapter is invalid");
  for (const bone of HUMANOID_BONES)
    if (typeof boneMap?.[bone] !== "string")
      issues.push(`skeleton.boneMap.${bone} is required`);
  if (!AVATAR_STATES.includes(candidate.defaultState as never))
    issues.push("defaultState is invalid");
  const camera = candidate.camera as Record<string, unknown> | undefined;
  if (
    typeof camera?.defaultDistance !== "number" ||
    camera.defaultDistance <= 0
  )
    issues.push("camera.defaultDistance must be positive");
  if (!CAMERA_MODES.includes(camera?.defaultMode as never))
    issues.push("camera.defaultMode is invalid");
  const animations = candidate.animations as
    | Record<string, unknown>
    | undefined;
  if (!animations?.clipMap || typeof animations.clipMap !== "object")
    issues.push("animations.clipMap is required");
  if (typeof animations?.crossfadeMs !== "number" || animations.crossfadeMs < 0)
    issues.push("animations.crossfadeMs must be non-negative");
  if (!candidate.capabilities || typeof candidate.capabilities !== "object")
    issues.push("capabilities is required");
  if (
    candidate.defaultOutfit !== undefined &&
    (typeof candidate.defaultOutfit !== "string" || !candidate.defaultOutfit)
  )
    issues.push("defaultOutfit is invalid");
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as AvatarManifest;
}
