import { MOUNIR_AVATAR_MANIFEST, AvatarRegistryValidationError, compareAvatarVersions, hashAvatarManifest, normalizeAvatarManifest } from "@1122/avatar-registry";
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

describe("avatar asset registry validation",()=>{
  it("validates and hashes complete provider-independent manifests",()=>{
    expect(normalizeAvatarManifest(MOUNIR_AVATAR_MANIFEST)).toBe(MOUNIR_AVATAR_MANIFEST);
    expect(hashAvatarManifest(MOUNIR_AVATAR_MANIFEST)).toMatch(/^[a-f0-9]{64}$/);
    expect(compareAvatarVersions("1.10.0","1.2.9")).toBe(1);
    expect(compareAvatarVersions("1.0","1.0.0")).toBe(0);
  });
  it("keeps the system seed snapshot equal to the production Mounir manifest",async()=>{
    const path=fileURLToPath(new URL("../assets/avatars/mounir/manifest.json",import.meta.url));
    expect(JSON.parse(await readFile(path,"utf8"))).toEqual(MOUNIR_AVATAR_MANIFEST);
  });
  it("rejects invalid IDs, versions, licenses, and traversal-shaped models",()=>{
    for(const manifest of [
      {...MOUNIR_AVATAR_MANIFEST,id:"Mounir"},
      {...MOUNIR_AVATAR_MANIFEST,version:"latest"},
      {...MOUNIR_AVATAR_MANIFEST,source:{...MOUNIR_AVATAR_MANIFEST.source,license:" "}},
      {...MOUNIR_AVATAR_MANIFEST,model:{...MOUNIR_AVATAR_MANIFEST.model,path:"/avatars/../secret.glb"}},
      {...MOUNIR_AVATAR_MANIFEST,capabilities:{...MOUNIR_AVATAR_MANIFEST.capabilities,visemes:"yes"}},
    ])expect(()=>normalizeAvatarManifest(manifest)).toThrowError(AvatarRegistryValidationError);
  });
});
