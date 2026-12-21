import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const MEI_1122_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "mei-1122",
  name: "Mei 1122",
  version: "1.2.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Female_Adult_08_facial with texture-authored 1122 polo",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/mei-1122/outfits/black-1122-tshirt/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "black-1122-tshirt",
  thumbnail: "/avatars/mei-1122/thumbnail/mei-1122.png",
};
