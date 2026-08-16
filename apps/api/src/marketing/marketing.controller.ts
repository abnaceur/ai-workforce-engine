import {
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import {
  MarketingResearchService,
  SubmittedResearchSourceCollector,
  type MarketingResearchRun,
} from "@1122/marketing";

import { MARKETING_RESEARCH_SERVICE } from "../tokens.js";
import { RunMarketingResearchDto } from "./dto.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId/marketing")
export class MarketingController {
  constructor(
    @Inject(MARKETING_RESEARCH_SERVICE)
    private readonly research: MarketingResearchService,
  ) {}

  @Post("research")
  run(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: RunMarketingResearchDto,
  ): Promise<MarketingResearchRun> {
    const retrievedAt = new Date();
    const collector = new SubmittedResearchSourceCollector(
      input.sources.map((source) => ({
        url: source.url,
        title: source.title,
        excerpt: source.excerpt,
        ...(source.publishedAt
          ? { publishedAt: new Date(source.publishedAt) }
          : {}),
        retrievedAt: source.retrievedAt
          ? new Date(source.retrievedAt)
          : retrievedAt,
        confidence: source.confidence,
      })),
    );
    return this.research.run(
      {
        workerId,
        ...(input.taskId ? { taskId: input.taskId } : {}),
        objective: input.objective,
        ...(input.targetCount ? { targetCount: input.targetCount } : {}),
        minimumRelevance: input.minimumRelevance ?? 0.15,
      },
      collector,
      retrievedAt,
    );
  }
}
