import type { AvatarCapabilities, AvatarManifest } from "@1122/avatar-protocol";

export interface AvatarVersion {
  readonly id: string;
  readonly avatarId: string;
  readonly name: string;
  readonly version: string;
  readonly model: string;
  readonly license: string;
  readonly capabilities: AvatarCapabilities;
  readonly animations: readonly string[];
  readonly faceSupport: boolean;
  readonly visemeSupport: boolean;
  readonly manifest: AvatarManifest;
  readonly contentHash: string;
  readonly createdAt: Date;
}

export interface AvatarAsset {
  readonly id: string;
  readonly name: string;
  readonly currentVersion: AvatarVersion;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AvatarAssetRegistry {
  register(manifest: unknown): Promise<AvatarAsset>;
  get(id: string): Promise<AvatarAsset | undefined>;
  getVersion(id: string, version: string): Promise<AvatarVersion | undefined>;
  list(): Promise<readonly AvatarAsset[]>;
  versions(id: string): Promise<readonly AvatarVersion[]>;
}
