import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const EMIRATI_MAN_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "emirati-man",
  name: "Rashid — Emirati",
  version: "1.1.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Male_Adult_21_facial",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/emirati-man/outfits/white-kandura-ghutra/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "white-kandura-ghutra",
  thumbnail: "/avatars/emirati-man/thumbnail/emirati-man.png",
};
