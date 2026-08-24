import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const AMARA_AFRICA_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "amara-africa",
  name: "Amara",
  version: "1.0.0",
  workerRole: "general",
  source: {
    provider: "Microsoft RocketBox",
    asset: "Business_Female_01_facial",
    license: "MIT",
    urls: ["https://github.com/microsoft/Microsoft-Rocketbox"],
  },
  model: {
    path: "/avatars/amara-africa/outfits/business-suit/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "business-suit",
  thumbnail: "/avatars/amara-africa/thumbnail/amara-africa.png",
};
