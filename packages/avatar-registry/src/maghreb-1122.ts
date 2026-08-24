import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const MAGHREB_1122_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "maghreb-1122",
  name: "Maghreb 1122",
  version: "1.0.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Male_Adult_17_facial head with Male_Adult_16_facial T-shirt body",
    license: "MIT",
    urls: [
      "https://github.com/microsoft/Microsoft-Rocketbox",
      "https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Avatars/Adults",
    ],
  },
  model: {
    path: "/avatars/maghreb-1122/outfits/black-1122-tshirt/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "black-1122-tshirt",
  thumbnail: "/avatars/maghreb-1122/thumbnail/maghreb-1122.png",
};
