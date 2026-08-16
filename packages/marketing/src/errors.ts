export class MarketingResearchError extends Error {
  constructor(
    readonly code:
      | "MARKETING_RESEARCH_INVALID"
      | "MARKETING_RESEARCH_WORKER_INVALID"
      | "MARKETING_RESEARCH_TASK_INVALID"
      | "MARKETING_CONTENT_INVALID"
      | "MARKETING_CONTENT_NOT_FOUND"
      | "MARKETING_CONTENT_STAGE_CONFLICT"
      | "MARKETING_CONTENT_APPROVAL_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "MarketingResearchError";
  }
}
