import { parseAvatarOutfitManifest, type AvatarManifest, type AvatarOutfitManifest } from "@1122/avatar-protocol";

/** Resolves wardrobe data without coupling the renderer to Mounir or MakeHuman. */
export class OutfitManager {
  constructor(private readonly baseUrl = "/avatars") {}

  async loadManifest(avatarId: string): Promise<AvatarOutfitManifest> {
    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(avatarId)}/outfits/manifest.json`);
    if (!response.ok) throw new Error(`Outfit manifest ${avatarId} returned HTTP ${response.status}`);
    return parseAvatarOutfitManifest(await response.json());
  }

  async resolve(avatar: AvatarManifest, outfitId?: string): Promise<AvatarManifest> {
    const wardrobe = await this.loadManifest(avatar.id);
    const selectedId = outfitId ?? wardrobe.default;
    if (!selectedId) return avatar;
    const selected = wardrobe.outfits[selectedId];
    if (!selected?.active) throw new Error(`Outfit ${selectedId} is not active for ${avatar.id}`);
    return {
      ...avatar,
      model: { ...avatar.model, path: selected.characterModel },
    };
  }
}
