import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const LAYLA_HIJAB_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "layla-hijab",
  name: "Layla — Hijab",
  version: "1.0.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Female_Adult_06_facial",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/layla-hijab/outfits/modest-hijab/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "modest-hijab",
  thumbnail: "/avatars/layla-hijab/thumbnail/layla-hijab.png",
};
