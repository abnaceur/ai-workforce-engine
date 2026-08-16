import type {
  MarketingResearchRequest,
  MarketingResearchRun,
  ResearchSourceCollector,
  ResearchSourceInput,
  RunMarketingResearchInput,
} from "./contracts.js";
import { prepareMarketingResearch } from "./pipeline.js";
import { MarketingResearchError } from "./errors.js";
import type { PostgresMarketingResearchRepository } from "./repository.js";

export class SubmittedResearchSourceCollector implements ResearchSourceCollector {
  constructor(private readonly sources: readonly ResearchSourceInput[]) {}
  async collect(): Promise<readonly ResearchSourceInput[]> {
    return this.sources;
  }
}

export class MarketingResearchService {
  constructor(
    private readonly repository: PostgresMarketingResearchRepository,
  ) {}

  async run(
    input: RunMarketingResearchInput,
    collector: ResearchSourceCollector,
    now = new Date(),
  ): Promise<MarketingResearchRun> {
    const targetCount =
      input.targetCount ?? (await this.repository.targetCount(input.workerId));
    if (!targetCount)
      throw new MarketingResearchError(
        "MARKETING_RESEARCH_INVALID",
        "A target count is required when the domain has no enabled content-opportunities target",
      );
    const request: MarketingResearchRequest = { ...input, targetCount };
    const sources = await collector.collect(request);
    return this.repository.save(
      prepareMarketingResearch(request, sources, now),
    );
  }
}
