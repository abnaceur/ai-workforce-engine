export interface ResearchSourceInput {
  readonly url: string;
  readonly title: string;
  readonly excerpt: string;
  readonly publishedAt?: Date;
  readonly retrievedAt: Date;
  readonly confidence: number;
}

export interface MarketingResearchRequest {
  readonly workerId: string;
  readonly taskId?: string;
  readonly objective: string;
  readonly targetCount: number;
  readonly minimumRelevance: number;
}

export interface RunMarketingResearchInput extends Omit<
  MarketingResearchRequest,
  "targetCount"
> {
  readonly targetCount?: number;
}

export interface CollectedResearchSource extends ResearchSourceInput {
  readonly canonicalUrl: string;
  readonly contentHash: string;
}

export interface PreparedResearchOpportunity {
  readonly title: string;
  readonly summary: string;
  readonly mapping: string;
  readonly relevanceScore: number;
  readonly opportunityScore: number;
  readonly reasoningSummary: string;
  readonly sourceCanonicalUrls: readonly string[];
}

export interface PreparedMarketingResearch {
  readonly request: MarketingResearchRequest;
  readonly sources: readonly CollectedResearchSource[];
  readonly opportunities: readonly PreparedResearchOpportunity[];
  readonly reasoningSummary: string;
}

export interface PersistedResearchSource extends CollectedResearchSource {
  readonly id: string;
}

export interface ResearchOpportunity extends Omit<
  PreparedResearchOpportunity,
  "sourceCanonicalUrls"
> {
  readonly id: string;
  readonly sourceIds: readonly string[];
}

export interface MarketingResearchRun {
  readonly id: string;
  readonly workerId: string;
  readonly taskId?: string;
  readonly objective: string;
  readonly targetCount: number;
  readonly minimumRelevance: number;
  readonly status: "completed";
  readonly reasoningSummary: string;
  readonly sources: readonly PersistedResearchSource[];
  readonly opportunities: readonly ResearchOpportunity[];
  readonly createdAt: Date;
  readonly completedAt: Date;
}

export interface ResearchSourceCollector {
  collect(
    request: MarketingResearchRequest,
  ): Promise<readonly ResearchSourceInput[]>;
}
