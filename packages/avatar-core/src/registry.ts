import { parseAvatarManifest, type AvatarManifest } from "@1122/avatar-protocol";
import { OutfitManager } from "./OutfitManager.js";

export class HttpAvatarRegistry {
  readonly #outfits: OutfitManager;

  constructor(private readonly baseUrl = "/avatars") {
    this.#outfits = new OutfitManager(baseUrl);
  }

  async get(id: string, outfit?: string): Promise<AvatarManifest> {
    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(id)}/manifest.json`);
    if (!response.ok) throw new Error(`Avatar manifest ${id} returned HTTP ${response.status}`);
    const avatar = parseAvatarManifest(await response.json());
    const selectedOutfit = outfit ?? avatar.defaultOutfit;
    return selectedOutfit ? this.#outfits.resolve(avatar, selectedOutfit) : avatar;
  }
}
