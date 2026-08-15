import { readFile } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { parseAvatarManifest } from "@1122/avatar-protocol";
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
    const modelPath = fileURLToPath(
      new URL(`../../assets${manifest.model.path}`, import.meta.url),
    );
    const document = await new NodeIO().read(modelPath);
    const root = document.getRoot();
    const nodeNames = new Set(root.listNodes().map((node) => node.getName()));
    const animationNames = new Set(
      root.listAnimations().map((animation) => animation.getName()),
    );

    expect(modelPath.startsWith(repositoryRoot)).toBe(true);
    expect(root.listMeshes().length).toBeGreaterThan(0);
    expect(root.listSkins().length).toBeGreaterThan(0);
    expect(animationNames.size).toBeGreaterThan(0);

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
  });
});
