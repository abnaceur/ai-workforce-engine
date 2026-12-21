import {
  AMARA_AFRICA_AVATAR_MANIFEST,
  EMIRATI_MAN_AVATAR_MANIFEST,
  EMIRATI_WOMAN_AVATAR_MANIFEST,
  KAI_1122_AVATAR_MANIFEST,
  LAYLA_HIJAB_AVATAR_MANIFEST,
  MEI_1122_AVATAR_MANIFEST,
  MAGHREB_1122_AVATAR_MANIFEST,
  MRH_RAOUF_AVATAR_MANIFEST,
  MOUNIR_AVATAR_MANIFEST,
  AvatarRegistryValidationError,
  compareAvatarVersions,
  hashAvatarManifest,
  normalizeAvatarManifest,
} from "@1122/avatar-registry";
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

describe("avatar asset registry validation", () => {
  it("validates and hashes complete provider-independent manifests", () => {
    expect(normalizeAvatarManifest(MOUNIR_AVATAR_MANIFEST)).toBe(
      MOUNIR_AVATAR_MANIFEST,
    );
    expect(hashAvatarManifest(MOUNIR_AVATAR_MANIFEST)).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(compareAvatarVersions("1.10.0", "1.2.9")).toBe(1);
    expect(compareAvatarVersions("1.0", "1.0.0")).toBe(0);
  });
  it("keeps the system seed snapshot equal to the production Moneer manifest", async () => {
    const path = fileURLToPath(
      new URL("../assets/avatars/mounir/manifest.json", import.meta.url),
    );
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(
      MOUNIR_AVATAR_MANIFEST,
    );
  });
  it("keeps the Maghreb 1122 seed equal to its production manifest", async () => {
    const path = fileURLToPath(
      new URL("../assets/avatars/maghreb-1122/manifest.json", import.meta.url),
    );
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(
      MAGHREB_1122_AVATAR_MANIFEST,
    );
  });
  it("keeps the MrH Raouf seed equal to its production manifest", async () => {
    const path = fileURLToPath(
      new URL("../assets/avatars/mrh-raouf/manifest.json", import.meta.url),
    );
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(
      MRH_RAOUF_AVATAR_MANIFEST,
    );
  });
  it.each([
    ["kai-1122", KAI_1122_AVATAR_MANIFEST],
    ["layla-hijab", LAYLA_HIJAB_AVATAR_MANIFEST],
    ["amara-africa", AMARA_AFRICA_AVATAR_MANIFEST],
    ["mei-1122", MEI_1122_AVATAR_MANIFEST],
    ["emirati-man", EMIRATI_MAN_AVATAR_MANIFEST],
    ["emirati-woman", EMIRATI_WOMAN_AVATAR_MANIFEST],
  ])(
    "keeps the %s seed equal to its production manifest",
    async (id, manifest) => {
      const path = fileURLToPath(
        new URL(`../assets/avatars/${id}/manifest.json`, import.meta.url),
      );
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(manifest);
    },
  );
  it("rejects invalid IDs, versions, licenses, and traversal-shaped models", () => {
    for (const manifest of [
      { ...MOUNIR_AVATAR_MANIFEST, id: "Mounir" },
      { ...MOUNIR_AVATAR_MANIFEST, version: "latest" },
      {
        ...MOUNIR_AVATAR_MANIFEST,
        source: { ...MOUNIR_AVATAR_MANIFEST.source, license: " " },
      },
      {
        ...MOUNIR_AVATAR_MANIFEST,
        model: {
          ...MOUNIR_AVATAR_MANIFEST.model,
          path: "/avatars/../secret.glb",
        },
      },
      {
        ...MOUNIR_AVATAR_MANIFEST,
        capabilities: {
          ...MOUNIR_AVATAR_MANIFEST.capabilities,
          visemes: "yes",
        },
      },
    ])
      expect(() => normalizeAvatarManifest(manifest)).toThrowError(
        AvatarRegistryValidationError,
      );
  });
});
