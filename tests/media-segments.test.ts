import { selectHighlightSegments, shortPath } from "@1122/media";
import { describe, expect, it } from "vitest";

describe("video highlight selection", () => {
  it("ranks non-overlapping bounded transcript segments deterministically", () => {
    expect(
      selectHighlightSegments(
        [
          {
            text: "Opening context.",
            startMs: 0,
            endMs: 10_000,
            confidence: 0.4,
          },
          {
            text: "Strong AI education opportunity for 1122.",
            startMs: 20_000,
            endMs: 40_000,
            confidence: 0.95,
          },
          {
            text: "Overlapping weaker detail.",
            startMs: 25_000,
            endMs: 35_000,
            confidence: 0.3,
          },
          {
            text: "Closing recommendation.",
            startMs: 70_000,
            endMs: 90_000,
            confidence: 0.8,
          },
        ],
        3,
      ).map(({ startMs, title }) => ({ startMs, title })),
    ).toEqual([
      { startMs: 0, title: "Opening context." },
      { startMs: 20_000, title: "Strong AI education opportunity for 1122." },
      { startMs: 70_000, title: "Closing recommendation." },
    ]);
    expect(shortPath("11111111-1111-4111-8111-111111111111", 0)).toBe(
      "/workspace/media/processed/11111111-1111-4111-8111-111111111111-short-01.mp4",
    );
  });
});
