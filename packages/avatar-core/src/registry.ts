import { parseAvatarManifest, type AvatarManifest } from "@1122/avatar-protocol";

export class HttpAvatarRegistry {
  constructor(private readonly baseUrl = "/avatars") {}

  async get(id: string): Promise<AvatarManifest> {
    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(id)}/manifest.json`);
    if (!response.ok) throw new Error(`Avatar manifest ${id} returned HTTP ${response.status}`);
    return parseAvatarManifest(await response.json());
  }
}
