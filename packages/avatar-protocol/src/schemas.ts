import { AVATAR_STATES, CAMERA_MODES, HUMANOID_BONES, type AvatarManifest, type AvatarOutfitManifest } from "./types.js";

export class ManifestValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid avatar manifest: ${issues.join(", ")}`);
    this.name = "ManifestValidationError";
  }
}

export function parseAvatarOutfitManifest(value: unknown): AvatarOutfitManifest {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ManifestValidationError(["outfit manifest must be an object"]);
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== "1.0") issues.push("outfit schemaVersion must be 1.0");
  const outfits = candidate.outfits;
  if (!outfits || typeof outfits !== "object" || Array.isArray(outfits))
    issues.push("outfits must be an object");
  const definitions = outfits && typeof outfits === "object" && !Array.isArray(outfits)
    ? outfits as Record<string, unknown>
    : {};
  const assetPath = /^\/avatars\/[a-z0-9][a-z0-9/_-]*\.glb$/;
  for (const [id, definition] of Object.entries(definitions)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 100)
      issues.push(`outfit id ${id} is invalid`);
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
      issues.push(`outfit ${id} must be an object`);
      continue;
    }
    const item = definition as Record<string, unknown>;
    for (const path of ["model", "characterModel"] as const)
      if (typeof item[path] !== "string" || !assetPath.test(item[path])) issues.push(`outfit ${id}.${path} is invalid`);
    for (const field of ["type", "license", "source"] as const)
      if (typeof item[field] !== "string" || !item[field].trim() || item[field].length > 1_000) issues.push(`outfit ${id}.${field} is invalid`);
    if (typeof item.active !== "boolean") issues.push(`outfit ${id}.active is invalid`);
  }
  if (candidate.default !== undefined) {
    if (typeof candidate.default !== "string" || !definitions[candidate.default]) issues.push("default outfit is invalid");
    else if ((definitions[candidate.default] as { active?: unknown }).active !== true) issues.push("default outfit must be active");
  }
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as AvatarOutfitManifest;
}

export function parseAvatarManifest(value: unknown): AvatarManifest {
  const issues: string[] = [];
  if (!value || typeof value !== "object") throw new ManifestValidationError(["manifest must be an object"]);
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== "1.0") issues.push("schemaVersion must be 1.0");
  for (const key of ["id", "name", "version", "workerRole"] as const) {
    if (typeof candidate[key] !== "string" || candidate[key].length === 0) issues.push(`${key} is required`);
  }
  const model = candidate.model as Record<string, unknown> | undefined;
  if (typeof model?.path !== "string" || !model.path) issues.push("model.path is required");
  if (model?.rig !== "1122-humanoid-v1") issues.push("model.rig must be 1122-humanoid-v1");
  const skeleton = candidate.skeleton as Record<string, unknown> | undefined;
  const boneMap = skeleton?.boneMap as Record<string, unknown> | undefined;
  if (skeleton?.adapter !== "quaternius" && skeleton?.adapter !== "1122") issues.push("skeleton.adapter is invalid");
  for (const bone of HUMANOID_BONES) if (typeof boneMap?.[bone] !== "string") issues.push(`skeleton.boneMap.${bone} is required`);
  if (!AVATAR_STATES.includes(candidate.defaultState as never)) issues.push("defaultState is invalid");
  const camera = candidate.camera as Record<string, unknown> | undefined;
  if (typeof camera?.defaultDistance !== "number" || camera.defaultDistance <= 0) issues.push("camera.defaultDistance must be positive");
  if (!CAMERA_MODES.includes(camera?.defaultMode as never)) issues.push("camera.defaultMode is invalid");
  const animations = candidate.animations as Record<string, unknown> | undefined;
  if (!animations?.clipMap || typeof animations.clipMap !== "object") issues.push("animations.clipMap is required");
  if (typeof animations?.crossfadeMs !== "number" || animations.crossfadeMs < 0) issues.push("animations.crossfadeMs must be non-negative");
  if (!candidate.capabilities || typeof candidate.capabilities !== "object") issues.push("capabilities is required");
  if (candidate.defaultOutfit !== undefined && (typeof candidate.defaultOutfit !== "string" || !candidate.defaultOutfit)) issues.push("defaultOutfit is invalid");
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as AvatarManifest;
}
