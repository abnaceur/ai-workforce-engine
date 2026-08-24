import { readFile, stat } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import {
  parseAvatarManifest,
  parseAvatarOutfitManifest,
  parseThirdPartyAssetMetadata,
} from "@1122/avatar-protocol";
import { describe, expect, it } from "vitest";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const manifestPath = fileURLToPath(
  new URL("../../assets/avatars/mounir/manifest.json", import.meta.url),
);

describe("Moneer production asset", () => {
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
    if (!wardrobe.default) throw new Error("Moneer wardrobe has no default");
    expect(manifest.defaultOutfit).toBe(wardrobe.default);
    expect(Object.keys(wardrobe.outfits)).toEqual(["white-thobe"]);
    expect(wardrobe.outfits["white-thobe"]).toMatchObject({
      characterModel: "/avatars/mounir/outfits/white-thobe/avatar.glb",
      enabled: true,
      active: true,
    });
    const outfit = wardrobe.outfits[wardrobe.default];
    if (!outfit) throw new Error("Moneer default outfit is missing");
    expect(outfit).toMatchObject({
      license: "MIT",
      type: "complete-character",
    });
    expect(outfit?.source).toContain("RocketBox");
    const metadata = parseThirdPartyAssetMetadata(
      JSON.parse(
        await readFile(
          fileURLToPath(
            new URL(
              "../../assets/clothing/mounir-business-suit/metadata/asset.json",
              import.meta.url,
            ),
          ),
          "utf8",
        ),
      ),
    );
    expect(metadata).toMatchObject({
      author: "MargaretToigo",
      license: "CC0-1.0",
      commercialUse: true,
      modificationAllowed: true,
      redistributionAllowed: true,
      modified: true,
    });
    expect(metadata.modifications?.length).toBeGreaterThan(0);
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
      eyeTracking: true,
      visemes: true,
      facialExpressions: true,
    });
    const targetNames = new Set(
      root.listMeshes().flatMap((mesh) => {
        const names = mesh.getExtras().targetNames;
        return Array.isArray(names)
          ? names.filter((name): name is string => typeof name === "string")
          : [];
      }),
    );
    expect(
      Math.max(
        ...root
          .listMeshes()
          .flatMap((mesh) => mesh.listPrimitives())
          .map((primitive) => primitive.listTargets().length),
      ),
    ).toBeGreaterThanOrEqual(67);
    for (const morph of [
      "viseme_sil",
      "viseme_PP",
      "viseme_FF",
      "viseme_TH",
      "viseme_DD",
      "viseme_kk",
      "viseme_CH",
      "viseme_SS",
      "viseme_nn",
      "viseme_RR",
      "viseme_aa",
      "viseme_E",
      "viseme_ih",
      "viseme_oh",
      "viseme_ou",
      "eyeBlinkLeft",
      "eyeBlinkRight",
      "jawOpen",
      "mouthSmileLeft",
      "mouthSmileRight",
      "browInnerUp",
    ])
      expect(targetNames, `missing facial morph ${morph}`).toContain(morph);
    expect(root.listSkins().length).toBeGreaterThan(0);
    expect(animationNames.size).toBeGreaterThan(0);
    expect(nodeNames).toContain("Moneer_White_Thobe");
    const materialNames = new Set(
      root.listMaterials().map((material) => material.getName()),
    );
    expect(materialNames).toContain("m251_body");
    expect(materialNames).toContain("m251_head");
    expect(materialNames).toContain("m251_keffiyeh");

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

    for (const original of [
      "../../assets/clothing/mounir-business-suit/source/original-suit/suit3.obj",
      "../../assets/clothing/mounir-business-suit/source/original-suit/toigo_male_suit_3.mhclo",
      "../../assets/clothing/mounir-business-suit/source/original-shoes/shoes01.obj",
      "../../assets/clothing/mounir-business-suit/metadata/LICENSE",
      "../../assets/clothing/mounir-business-suit/metadata/SOURCE.md",
    ])
      expect(
        (await stat(fileURLToPath(new URL(original, import.meta.url)))).size,
        `missing preserved source ${original}`,
      ).toBeGreaterThan(0);

    for (const provenance of [
      "../../assets/avatars/mounir/source/rocketbox/LICENSE.md",
      "../../assets/avatars/mounir/source/rocketbox/SOURCE.md",
      "../../assets/avatars/mounir/source/rocketbox/SHA256SUMS",
      "../../assets/avatars/mounir/source/rocketbox/build-report.json",
    ])
      expect(
        (await stat(fileURLToPath(new URL(provenance, import.meta.url)))).size,
        `missing RocketBox provenance ${provenance}`,
      ).toBeGreaterThan(0);

    const validationCases = JSON.parse(
      await readFile(
        fileURLToPath(
          new URL("../avatar/mounir/validation-cases.json", import.meta.url),
        ),
        "utf8",
      ),
    ) as { requiredRenders: string[] };
    for (const render of validationCases.requiredRenders)
      expect(
        (
          await stat(
            fileURLToPath(
              new URL(
                `../../assets/avatars/mounir/previews/${render}.png`,
                import.meta.url,
              ),
            ),
          )
        ).size,
        `missing validation render ${render}`,
      ).toBeGreaterThan(0);
  });
});
