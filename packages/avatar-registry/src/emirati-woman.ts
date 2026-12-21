import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const EMIRATI_WOMAN_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "emirati-woman",
  name: "Noura — Emirati",
  version: "1.2.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Female_Adult_10_facial",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/emirati-woman/outfits/black-abaya/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "black-abaya",
  thumbnail: "/avatars/emirati-woman/thumbnail/emirati-woman.png",
};
