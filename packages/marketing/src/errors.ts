export class MarketingResearchError extends Error {
  constructor(
    readonly code:
      | "MARKETING_RESEARCH_INVALID"
      | "MARKETING_RESEARCH_WORKER_INVALID"
      | "MARKETING_RESEARCH_TASK_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "MarketingResearchError";
  }
}
