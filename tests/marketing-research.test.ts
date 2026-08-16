import {
  MarketingResearchError,
  canonicalResearchUrl,
  prepareMarketingResearch,
  type MarketingResearchRequest,
  type ResearchSourceInput,
} from "@1122/marketing";
import { describe, expect, it } from "vitest";

const now = new Date("2026-08-16T12:00:00.000Z");
const request: MarketingResearchRequest = {
  workerId: "11111111-1111-4111-8111-111111111111",
  objective: "Research AI education opportunities for 1122",
  targetCount: 3,
  minimumRelevance: 0.15,
};

function source(
  url: string,
  title: string,
  excerpt: string,
  confidence = 0.8,
): ResearchSourceInput {
  return {
    url,
    title,
    excerpt,
    publishedAt: new Date("2026-08-15T12:00:00.000Z"),
    retrievedAt: now,
    confidence,
  };
}

describe("marketing research pipeline", () => {
  it("normalizes tracking URLs, removes duplicates, scores evidence, and cites every opportunity", () => {
    expect(
      canonicalResearchUrl(
        "https://Example.com/research/?utm_source=newsletter&topic=ai#section",
      ),
    ).toBe("https://example.com/research?topic=ai");
    const result = prepareMarketingResearch(
      request,
      [
        source(
          "https://example.com/ai-education?utm_source=feed",
          "AI education pilots expand",
          "Education teams are evaluating AI learning support.",
          0.9,
        ),
        source(
          "https://example.com/ai-education?utm_campaign=duplicate",
          "Duplicate title",
          "This duplicate must be removed by canonical URL.",
        ),
        source(
          "https://research.example.org/1122-ai",
          "1122 AI education opportunity",
          "A sourced AI education topic relevant to the 1122 objective.",
          0.95,
        ),
        source(
          "https://example.net/weather",
          "Regional weather report",
          "Rainfall totals and wind forecasts.",
        ),
      ],
      now,
    );
    expect(result.sources).toHaveLength(3);
    expect(result.opportunities).toHaveLength(2);
    expect(result.reasoningSummary).toContain(
      "retained 3 after canonical and content deduplication",
    );
    expect(
      result.opportunities.every(
        ({ sourceCanonicalUrls, summary, mapping }) =>
          sourceCanonicalUrls.length > 0 &&
          result.sources.some(({ canonicalUrl }) =>
            sourceCanonicalUrls.includes(canonicalUrl),
          ) &&
          summary.length > 0 &&
          mapping.includes(request.objective),
      ),
    ).toBe(true);
    expect(result.opportunities[0]?.opportunityScore).toBeGreaterThanOrEqual(
      result.opportunities[1]?.opportunityScore ?? 0,
    );
  });

  it("rejects unsupported URLs, empty evidence, future timestamps, and invalid policy bounds", () => {
    expect(() => canonicalResearchUrl("file:///etc/passwd")).toThrow(
      MarketingResearchError,
    );
    expect(() =>
      prepareMarketingResearch(
        request,
        [source("https://example.com/blank", "", "Evidence")],
        now,
      ),
    ).toThrow(/title, excerpt/);
    expect(() =>
      prepareMarketingResearch(
        request,
        [
          {
            ...source("https://example.com/future", "AI education", "Evidence"),
            publishedAt: new Date("2026-08-17T12:00:00.000Z"),
          },
        ],
        now,
      ),
    ).toThrow(/future/);
    expect(() =>
      prepareMarketingResearch({ ...request, targetCount: 0 }, [], now),
    ).toThrow(/target count/);
  });
});
