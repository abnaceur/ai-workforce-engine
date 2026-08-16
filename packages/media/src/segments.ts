import type { MediaTranscriptSegment } from "./contracts.js";

export interface HighlightSegment {
  readonly startMs: number;
  readonly endMs: number;
  readonly title: string;
  readonly caption: string;
  readonly score: number;
}

function sentence(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return (
    normalized.split(/(?<=[.!?])\s+/, 1)[0]?.slice(0, 120) ??
    normalized.slice(0, 120)
  );
}

export function selectHighlightSegments(
  segments: readonly MediaTranscriptSegment[],
  maximum = 3,
): readonly HighlightSegment[] {
  const candidates = segments
    .filter(
      ({ text, startMs, endMs }) =>
        text.trim() &&
        startMs >= 0 &&
        endMs > startMs &&
        endMs - startMs <= 60_000,
    )
    .map((segment) => {
      const words = segment.text.trim().split(/\s+/).length;
      const duration = segment.endMs - segment.startMs;
      const paddedEnd = Math.min(
        segment.startMs + 60_000,
        Math.max(segment.endMs, segment.startMs + 15_000),
      );
      return Object.freeze({
        startMs: segment.startMs,
        endMs: paddedEnd,
        title: sentence(segment.text),
        caption: segment.text.replace(/\s+/g, " ").trim().slice(0, 500),
        score:
          Math.round(
            ((segment.confidence ?? 0.5) * 0.7 +
              (Math.min(words / Math.max(duration / 1_000, 1), 4) / 4) * 0.3) *
              10_000,
          ) / 10_000,
      });
    })
    .sort(
      (left, right) => right.score - left.score || left.startMs - right.startMs,
    );
  const selected: HighlightSegment[] = [];
  for (const candidate of candidates) {
    if (
      selected.some(
        (value) =>
          candidate.startMs < value.endMs && candidate.endMs > value.startMs,
      )
    )
      continue;
    selected.push(candidate);
    if (selected.length === maximum) break;
  }
  return Object.freeze(
    selected.sort((left, right) => left.startMs - right.startMs),
  );
}

export function shortPath(itemId: string, index: number): string {
  return `/workspace/media/processed/${itemId}-short-${String(index + 1).padStart(2, "0")}.mp4`;
}
