import { createHash } from "node:crypto";

import type {
  CollectedResearchSource,
  MarketingResearchRequest,
  PreparedMarketingResearch,
  PreparedResearchOpportunity,
  ResearchSourceInput,
} from "./contracts.js";
import { MarketingResearchError } from "./errors.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "with",
]);
const TRACKING_PARAMETERS = new Set(["fbclid", "gclid", "mc_cid", "mc_eid"]);

function rounded(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000;
}

function tokens(value: string): readonly string[] {
  return [...new Set(value.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter(
    (token) => token.length > 1 && !STOP_WORDS.has(token),
  );
}

export function canonicalResearchUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MarketingResearchError(
      "MARKETING_RESEARCH_INVALID",
      "Every research source must have a valid HTTP or HTTPS URL",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new MarketingResearchError(
      "MARKETING_RESEARCH_INVALID",
      "Research source URLs must use HTTP or HTTPS",
    );
  url.hash = "";
  for (const key of [...url.searchParams.keys()])
    if (
      key.toLowerCase().startsWith("utm_") ||
      TRACKING_PARAMETERS.has(key.toLowerCase())
    )
      url.searchParams.delete(key);
  url.hostname = url.hostname.toLowerCase();
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}

function collected(
  source: ResearchSourceInput,
  now: Date,
): CollectedResearchSource {
  const title = source.title.trim();
  const excerpt = source.excerpt.trim();
  if (!title || !excerpt || source.confidence < 0 || source.confidence > 1)
    throw new MarketingResearchError(
      "MARKETING_RESEARCH_INVALID",
      "Research sources require a title, excerpt, and confidence from 0 to 1",
    );
  if (
    Number.isNaN(source.retrievedAt.getTime()) ||
    source.retrievedAt.getTime() > now.getTime() + 5 * 60_000 ||
    (source.publishedAt &&
      (Number.isNaN(source.publishedAt.getTime()) ||
        source.publishedAt.getTime() > now.getTime() + 5 * 60_000))
  )
    throw new MarketingResearchError(
      "MARKETING_RESEARCH_INVALID",
      "Research source timestamps cannot be invalid or in the future",
    );
  const canonicalUrl = canonicalResearchUrl(source.url);
  const contentHash = createHash("sha256")
    .update(`${title.toLowerCase()}\n${excerpt.toLowerCase()}`)
    .digest("hex");
  return Object.freeze({
    ...source,
    url: source.url,
    title,
    excerpt,
    canonicalUrl,
    contentHash,
  });
}

function recency(source: CollectedResearchSource, now: Date): number {
  if (!source.publishedAt) return 0.4;
  const days = Math.max(
    0,
    (now.getTime() - source.publishedAt.getTime()) / 86_400_000,
  );
  return Math.max(0, 1 - days / 30);
}

function relevance(
  objectiveTokens: readonly string[],
  source: CollectedResearchSource,
): { readonly score: number; readonly matched: readonly string[] } {
  const evidence = new Set(tokens(`${source.title} ${source.excerpt}`));
  const matched = objectiveTokens.filter((token) => evidence.has(token));
  return {
    score: rounded(
      objectiveTokens.length ? matched.length / objectiveTokens.length : 0,
    ),
    matched,
  };
}

function opportunity(
  request: MarketingResearchRequest,
  source: CollectedResearchSource,
  now: Date,
): PreparedResearchOpportunity | undefined {
  const evaluated = relevance(tokens(request.objective), source);
  if (evaluated.score < request.minimumRelevance) return undefined;
  const score = rounded(
    evaluated.score * 0.65 +
      source.confidence * 0.2 +
      recency(source, now) * 0.15,
  );
  return Object.freeze({
    title: source.title,
    summary: source.excerpt,
    mapping: `Potential relevance to 1122 objective “${request.objective}” through the source topic “${source.title}”.`,
    relevanceScore: evaluated.score,
    opportunityScore: score,
    reasoningSummary: `Matched ${evaluated.matched.length} objective terms (${evaluated.matched.join(", ") || "none"}); source confidence ${source.confidence.toFixed(2)}; evidence retained from one cited source.`,
    sourceCanonicalUrls: Object.freeze([source.canonicalUrl]),
  });
}

export function prepareMarketingResearch(
  request: MarketingResearchRequest,
  inputSources: readonly ResearchSourceInput[],
  now = new Date(),
): PreparedMarketingResearch {
  if (
    !request.objective.trim() ||
    request.targetCount < 1 ||
    request.targetCount > 20 ||
    request.minimumRelevance < 0 ||
    request.minimumRelevance > 1 ||
    inputSources.length === 0
  )
    throw new MarketingResearchError(
      "MARKETING_RESEARCH_INVALID",
      "Research requires sources, an objective, target count from 1 to 20, and relevance from 0 to 1",
    );

  const normalized = inputSources.map((source) => collected(source, now));
  const unique = new Map<string, CollectedResearchSource>();
  const hashes = new Set<string>();
  for (const source of normalized) {
    if (unique.has(source.canonicalUrl) || hashes.has(source.contentHash))
      continue;
    unique.set(source.canonicalUrl, source);
    hashes.add(source.contentHash);
  }
  const sources = [...unique.values()];
  const opportunities = sources
    .map((source) => opportunity(request, source, now))
    .filter((value): value is PreparedResearchOpportunity => Boolean(value))
    .sort(
      (left, right) =>
        right.opportunityScore - left.opportunityScore ||
        left.title.localeCompare(right.title),
    )
    .slice(0, request.targetCount);
  return Object.freeze({
    request: Object.freeze({ ...request, objective: request.objective.trim() }),
    sources: Object.freeze(sources),
    opportunities: Object.freeze(opportunities),
    reasoningSummary: `Evaluated ${inputSources.length} retrieved sources; retained ${sources.length} after canonical and content deduplication; ${opportunities.length} met the relevance threshold and target limit.`,
  });
}
