import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const KAI_1122_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "kai-1122",
  name: "Kai 1122",
  version: "1.0.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Male_Adult_09_facial head with Male_Adult_20_facial hoodie body",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/kai-1122/outfits/navy-1122-hoodie/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "navy-1122-hoodie",
  thumbnail: "/avatars/kai-1122/thumbnail/kai-1122.png",
};
