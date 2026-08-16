import { AVATAR_EXPRESSIONS, VISEMES } from "@1122/avatar-protocol";
import { EXPRESSION_MORPHS } from "@1122/avatar-three";
import { describe, expect, it } from "vitest";

describe("avatar expression layer", () => {
  it("provides every restrained semantic expression", () => {
    expect(Object.keys(EXPRESSION_MORPHS)).toEqual([...AVATAR_EXPRESSIONS]);
    for (const weights of Object.values(EXPRESSION_MORPHS))
      for (const weight of Object.values(weights)) {
        expect(weight).toBeGreaterThanOrEqual(0);
        expect(weight).toBeLessThanOrEqual(0.25);
      }
  });

  it("keeps expression morphs separate from lip-sync targets", () => {
    const lipTargets = new Set([
      "jawopen",
      ...VISEMES.flatMap((viseme) => [
        viseme.toLowerCase(),
        `viseme${viseme}`.toLowerCase(),
      ]),
    ]);
    for (const weights of Object.values(EXPRESSION_MORPHS))
      for (const morph of Object.keys(weights))
        expect(
          lipTargets.has(morph.replace(/[^a-z0-9]/gi, "").toLowerCase()),
        ).toBe(false);
  });
});
