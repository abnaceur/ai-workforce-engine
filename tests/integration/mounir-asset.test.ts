import { readFile } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import {
  parseAvatarManifest,
  parseAvatarOutfitManifest,
} from "@1122/avatar-protocol";
import { describe, expect, it } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = fileURLToPath(
  new URL("../../assets/avatars/mounir/manifest.json", import.meta.url),
);

describe("Mounir production asset", () => {
  it("satisfies its manifest's skeleton and animation contracts", async () => {
    const manifest = parseAvatarManifest(
      JSON.parse(await readFile(manifestPath, "utf8")),
    );
    const wardrobe = parseAvatarOutfitManifest(
      JSON.parse(
        await readFile(
          fileURLToPath(
            new URL(
              "../../assets/avatars/mounir/outfits/manifest.json",
              import.meta.url,
            ),
          ),
          "utf8",
        ),
      ),
    );
    if (!wardrobe.default) throw new Error("Mounir wardrobe has no default");
    expect(manifest.defaultOutfit).toBe(wardrobe.default);
    const outfit = wardrobe.outfits[wardrobe.default];
    if (!outfit) throw new Error("Mounir default outfit is missing");
    expect(outfit).toMatchObject({ license: "CC0-1.0" });
    expect(outfit?.source).toContain("MakeHuman");
    for (const licenseFile of [
      "mounir-formal-suit-01.json",
      "mounir-formal-shoes-01.json",
    ]) {
      const license = JSON.parse(
        await readFile(
          fileURLToPath(
            new URL(`../../assets/licenses/${licenseFile}`, import.meta.url),
          ),
          "utf8",
        ),
      ) as { license?: string; sourceUrl?: string; modifications?: unknown[] };
      expect(license.license).toBe("CC0-1.0");
      expect(license.sourceUrl).toMatch(/^https:\/\//);
      expect(license.modifications?.length).toBeGreaterThan(0);
    }
    const modelPath = fileURLToPath(
      new URL(`../../assets${outfit.characterModel}`, import.meta.url),
    );
    const document = await new NodeIO().read(modelPath);
    const root = document.getRoot();
    const nodeNames = new Set(root.listNodes().map((node) => node.getName()));
    const animationNames = new Set(
      root.listAnimations().map((animation) => animation.getName()),
    );

    expect(modelPath.startsWith(repositoryRoot)).toBe(true);
    expect(root.listMeshes().length).toBeGreaterThan(0);
    expect(manifest.capabilities).toMatchObject({
      speech: true,
      visemes: false,
    });
    expect(
      root
        .listMeshes()
        .flatMap((mesh) => mesh.listPrimitives())
        .every((primitive) => primitive.listTargets().length === 0),
    ).toBe(true);
    expect(root.listSkins().length).toBeGreaterThan(0);
    expect(animationNames.size).toBeGreaterThan(0);
    for (const garment of [
      "Outfit_White_Shirt_01",
      "Outfit_Smart_Trousers_01",
      "Outfit_Shoes",
    ]) {
      expect(nodeNames, `missing licensed garment ${garment}`).toContain(
        garment,
      );
    }

    for (const boneName of Object.values(manifest.skeleton.boneMap)) {
      expect(nodeNames, `missing manifest bone ${boneName}`).toContain(
        boneName,
      );
    }

    for (const clipName of Object.values(manifest.animations.clipMap)) {
      expect(
        animationNames,
        `missing manifest animation ${clipName}`,
      ).toContain(clipName);
    }
    for (const semantic of [
      "idle",
      "walk",
      "think",
      "speak",
      "present",
      "agree",
      "success",
      "sit",
      "sitting",
    ]) {
      expect(
        manifest.animations.clipMap[
          semantic as keyof typeof manifest.animations.clipMap
        ],
        `missing ${semantic} semantic`,
      ).toBeTruthy();
    }
  });
});
