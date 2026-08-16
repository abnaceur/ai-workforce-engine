export const MARKETING_CONTENT_TYPES = [
  "text_post",
  "image_post",
  "short_video",
  "long_form_video",
] as const;
export type MarketingContentType = (typeof MARKETING_CONTENT_TYPES)[number];

export const MARKETING_CONTENT_STAGES = [
  "idea",
  "research",
  "brief",
  "draft",
  "brand_validation",
  "approval",
  "publish",
  "analytics",
] as const;
export type MarketingContentStage = (typeof MARKETING_CONTENT_STAGES)[number];

export interface MarketingContentItem {
  readonly id: string;
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly type: MarketingContentType;
  readonly title: string;
  readonly stage: MarketingContentStage;
  readonly idea: string;
  readonly researchRunId?: string;
  readonly brief?: string;
  readonly draft?: string;
  readonly brandReport?: Readonly<{
    passed: boolean;
    issues: readonly string[];
  }>;
  readonly approvalId?: string;
  readonly publicationReceipt?: Readonly<Record<string, unknown>>;
  readonly analytics?: Readonly<Record<string, unknown>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateMarketingContentInput {
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
  readonly type: MarketingContentType;
  readonly title: string;
  readonly idea: string;
}

export interface AdvanceMarketingContentInput {
  readonly expectedStage: MarketingContentStage;
  readonly researchRunId?: string;
  readonly brief?: string;
  readonly draft?: string;
  readonly approvalId?: string;
  readonly publicationReceipt?: Readonly<Record<string, unknown>>;
  readonly analytics?: Readonly<Record<string, unknown>>;
}

const NEXT: Readonly<
  Record<MarketingContentStage, MarketingContentStage | undefined>
> = Object.freeze({
  idea: "research",
  research: "brief",
  brief: "draft",
  draft: "brand_validation",
  brand_validation: "approval",
  approval: "publish",
  publish: "analytics",
  analytics: undefined,
});

export function nextMarketingContentStage(
  stage: MarketingContentStage,
): MarketingContentStage | undefined {
  return NEXT[stage];
}

export function validateBrandDraft(draft: string): Readonly<{
  passed: boolean;
  issues: readonly string[];
}> {
  const normalized = draft.trim();
  const issues: string[] = [];
  if (!normalized) issues.push("Draft content is empty");
  if (normalized.length > 10_000)
    issues.push("Draft exceeds 10,000 characters");
  if (!/\b1122\b/i.test(normalized))
    issues.push("Draft does not identify 1122");
  if (/\b(guaranteed|100% guaranteed|no risk)\b/i.test(normalized))
    issues.push("Draft contains an unsupported absolute claim");
  return Object.freeze({
    passed: issues.length === 0,
    issues: Object.freeze(issues),
  });
}
