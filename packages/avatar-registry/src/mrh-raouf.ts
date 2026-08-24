import type { AvatarManifest } from "@1122/avatar-protocol";
import { MOUNIR_AVATAR_MANIFEST } from "./mounir.js";

export const MRH_RAOUF_AVATAR_MANIFEST: AvatarManifest = {
  ...MOUNIR_AVATAR_MANIFEST,
  id: "mrh-raouf",
  name: "MrH — Raouf",
  version: "1.0.0",
  workerRole: "student-life",
  source: {
    provider: "Microsoft RocketBox with 42 Abu Dhabi likeness reference",
    asset: "Male_Adult_17_facial adapted to Raouf reference",
    license: "MIT",
    urls: [
      "https://github.com/microsoft/Microsoft-Rocketbox",
      "https://42abudhabi.ae/meet-the-team/",
      "https://42abudhabi.ae/wp-content/uploads/2023/10/0G2A5895.jpeg",
    ],
  },
  model: {
    path: "/avatars/mrh-raouf/outfits/black-embroidered/avatar.glb",
    rig: "1122-humanoid-v1",
  },
  defaultOutfit: "black-embroidered",
  thumbnail: "/avatars/mrh-raouf/thumbnail/mrh-raouf.png",
};
