import { AVATAR_STATES, CAMERA_MODES, HUMANOID_BONES, type AvatarManifest } from "./types.js";

export class ManifestValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid avatar manifest: ${issues.join(", ")}`);
    this.name = "ManifestValidationError";
  }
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
  if (issues.length) throw new ManifestValidationError(issues);
  return candidate as unknown as AvatarManifest;
}
