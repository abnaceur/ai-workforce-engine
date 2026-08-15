import { afterEach, describe, expect, it, vi } from "vitest";
import { OutfitManager } from "@1122/avatar-core";
import type { AvatarManifest } from "@1122/avatar-protocol";

const baseAvatar = {
  id: "mounir",
  model: { path: "/avatars/mounir/base/mounir-base.glb" },
} as AvatarManifest;

describe("OutfitManager", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the base avatar unchanged when the wardrobe is empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      schemaVersion: "1.0",
      outfits: {},
    }), { status: 200, headers: { "content-type": "application/json" } })));

    const resolved = await new OutfitManager().resolve(baseAvatar);

    expect(resolved).toBe(baseAvatar);
    expect(resolved.model.path).toBe("/avatars/mounir/base/mounir-base.glb");
  });

  it("resolves an active licensed outfit to its complete character GLB", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      schemaVersion: "1.0",
      default: "formal-suit-01",
      outfits: {
        "formal-suit-01": {
          model: "/avatars/mounir/production/mounir-formal-suit-01.glb",
          characterModel: "/avatars/mounir/production/mounir-formal-suit-01.glb",
          type: "adapted-existing-geometry",
          license: "CC0-1.0",
          source: "MakeHuman system assets",
          active: true,
        },
      },
    }), { status: 200, headers: { "content-type": "application/json" } })));

    const resolved = await new OutfitManager().resolve(baseAvatar, "formal-suit-01");

    expect(resolved.model.path).toBe("/avatars/mounir/production/mounir-formal-suit-01.glb");
    expect(baseAvatar.model.path).toBe("/avatars/mounir/base/mounir-base.glb");
  });

  it("rejects inactive defaults and traversal-shaped model paths", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      schemaVersion: "1.0",
      default: "unsafe",
      outfits: {
        unsafe: { model: "/avatars/../secret.glb", characterModel: "/avatars/../secret.glb", type: "asset", license: "unknown", source: "test", active: false },
      },
    }), { status: 200 })));

    await expect(new OutfitManager().resolve(baseAvatar, "unsafe")).rejects.toThrow("Invalid avatar manifest");
  });
});
