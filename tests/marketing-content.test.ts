import {
  nextMarketingContentStage,
  validateBrandDraft,
  type MarketingContentStage,
} from "@1122/marketing";
import { describe, expect, it } from "vitest";

describe("marketing content workflow", () => {
  it("uses the canonical linear production stages", () => {
    const stages = ["idea"];
    let current: MarketingContentStage = "idea";
    for (;;) {
      const next = nextMarketingContentStage(current);
      if (!next) break;
      stages.push(next);
      current = next;
    }
    expect(stages).toEqual([
      "idea",
      "research",
      "brief",
      "draft",
      "brand_validation",
      "approval",
      "publish",
      "analytics",
    ]);
  });

  it("rejects empty, off-brand, and unsupported absolute claims", () => {
    expect(validateBrandDraft("")).toMatchObject({ passed: false });
    expect(validateBrandDraft("A generic post").issues).toContain(
      "Draft does not identify 1122",
    );
    expect(validateBrandDraft("1122 guarantees no risk").issues).toContain(
      "Draft contains an unsupported absolute claim",
    );
    expect(
      validateBrandDraft(
        "1122 helps teams explore evidence-backed AI learning.",
      ),
    ).toEqual({ passed: true, issues: [] });
  });
});
