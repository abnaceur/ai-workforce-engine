import type { DataSource, EntityManager } from "typeorm";

import type {
  AdvanceMarketingContentInput,
  CreateMarketingContentInput,
  MarketingContentItem,
  MarketingContentStage,
  MarketingContentType,
} from "./content.js";
import { nextMarketingContentStage, validateBrandDraft } from "./content.js";
import { MarketingResearchError } from "./errors.js";

interface ContentRow {
  readonly id: string;
  readonly worker_id: string;
  readonly task_id: string;
  readonly run_id: string;
  readonly type: MarketingContentType;
  readonly title: string;
  readonly stage: MarketingContentStage;
  readonly idea: string;
  readonly research_run_id: string | null;
  readonly brief: string | null;
  readonly draft: string | null;
  readonly brand_report: {
    readonly passed: boolean;
    readonly issues: readonly string[];
  } | null;
  readonly approval_id: string | null;
  readonly publication_receipt: Record<string, unknown> | null;
  readonly analytics: Record<string, unknown> | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const COLUMNS = `id,worker_id,task_id,run_id,type,title,stage,idea,
  research_run_id,brief,draft,brand_report,approval_id,publication_receipt,
  analytics,created_at,updated_at`;

function mutationRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Content mutation returned invalid data");
  return (
    Array.isArray(result[0]) && typeof result[1] === "number"
      ? result[0]
      : result
  ) as Row[];
}

function item(row: ContentRow): MarketingContentItem {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    taskId: row.task_id,
    runId: row.run_id,
    type: row.type,
    title: row.title,
    stage: row.stage,
    idea: row.idea,
    ...(row.research_run_id ? { researchRunId: row.research_run_id } : {}),
    ...(row.brief ? { brief: row.brief } : {}),
    ...(row.draft ? { draft: row.draft } : {}),
    ...(row.brand_report
      ? {
          brandReport: Object.freeze({
            passed: row.brand_report.passed,
            issues: Object.freeze([...row.brand_report.issues]),
          }),
        }
      : {}),
    ...(row.approval_id ? { approvalId: row.approval_id } : {}),
    ...(row.publication_receipt
      ? { publicationReceipt: Object.freeze({ ...row.publication_receipt }) }
      : {}),
    ...(row.analytics
      ? { analytics: Object.freeze({ ...row.analytics }) }
      : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function history(
  manager: EntityManager,
  contentId: string,
  stage: MarketingContentStage,
  detail: Readonly<Record<string, unknown>>,
): Promise<void> {
  await manager.query(
    `INSERT INTO marketing_content_stage_history (content_id,stage,detail)
     VALUES ($1,$2,$3::jsonb)`,
    [contentId, stage, JSON.stringify(detail)],
  );
}

function text(value: string | undefined, name: string): string {
  const normalized = value?.trim();
  if (!normalized)
    throw new MarketingResearchError(
      "MARKETING_CONTENT_INVALID",
      `${name} is required for this content stage`,
    );
  return normalized;
}

export class PostgresMarketingContentRepository {
  constructor(private readonly source: DataSource) {}

  async create(
    input: CreateMarketingContentInput,
  ): Promise<MarketingContentItem> {
    const title = text(input.title, "Title");
    const idea = text(input.idea, "Idea");
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const contexts = (await manager.query(
        `SELECT t.id FROM tasks t
         JOIN task_runs r ON r.task_id=t.id
         JOIN workers w ON w.id=t.worker_id AND w.deleted_at IS NULL
         JOIN domains d ON d.id=w.domain_id AND d.slug='digital-marketing'
           AND d.deleted_at IS NULL
         WHERE t.id=$1 AND t.worker_id=$2 AND r.id=$3
           AND t.status='running' AND r.status='running'
         FOR UPDATE OF t,r`,
        [input.taskId, input.workerId, input.runId],
      )) as Array<{ id: string }>;
      if (!contexts[0])
        throw new MarketingResearchError(
          "MARKETING_CONTENT_INVALID",
          "Content requires a running task and run owned by a Digital Marketing worker",
        );
      const rows = mutationRows<ContentRow>(
        await manager.query(
          `INSERT INTO marketing_content_items
             (worker_id,task_id,run_id,type,title,idea)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
          [input.workerId, input.taskId, input.runId, input.type, title, idea],
        ),
      );
      const row = rows[0];
      if (!row) throw new Error("Marketing content was not created");
      await history(manager, row.id, "idea", { idea });
      return item(row);
    });
  }

  async advance(
    workerId: string,
    id: string,
    input: AdvanceMarketingContentInput,
  ): Promise<MarketingContentItem> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const rows = (await manager.query(
        `SELECT ${COLUMNS} FROM marketing_content_items
         WHERE id=$1 AND worker_id=$2 FOR UPDATE`,
        [id, workerId],
      )) as ContentRow[];
      const current = rows[0];
      if (!current)
        throw new MarketingResearchError(
          "MARKETING_CONTENT_NOT_FOUND",
          "Marketing content was not found",
        );
      if (current.stage !== input.expectedStage)
        throw new MarketingResearchError(
          "MARKETING_CONTENT_STAGE_CONFLICT",
          `Expected ${input.expectedStage}, found ${current.stage}`,
        );
      const next = nextMarketingContentStage(current.stage);
      if (!next)
        throw new MarketingResearchError(
          "MARKETING_CONTENT_STAGE_CONFLICT",
          "Analytics is the terminal content stage",
        );

      let researchRunId = current.research_run_id;
      let brief = current.brief;
      let draft = current.draft;
      let brandReport = current.brand_report;
      let approvalId = current.approval_id;
      let publicationReceipt = current.publication_receipt;
      let analytics = current.analytics;
      if (next === "research") {
        researchRunId = text(input.researchRunId, "Research run ID");
        const references = (await manager.query(
          `SELECT id FROM marketing_research_runs
           WHERE id=$1 AND worker_id=$2 AND status='completed'`,
          [researchRunId, workerId],
        )) as Array<{ id: string }>;
        if (!references[0])
          throw new MarketingResearchError(
            "MARKETING_CONTENT_INVALID",
            "Research run is unavailable or belongs to another worker",
          );
      } else if (next === "brief") brief = text(input.brief, "Brief");
      else if (next === "draft") draft = text(input.draft, "Draft");
      else if (next === "brand_validation") {
        brandReport = validateBrandDraft(current.draft ?? "");
        if (!brandReport.passed)
          throw new MarketingResearchError(
            "MARKETING_CONTENT_INVALID",
            `Brand validation failed: ${brandReport.issues.join("; ")}`,
          );
      } else if (next === "approval") {
        approvalId = text(input.approvalId, "Approval ID");
        const approvals = (await manager.query(
          `SELECT id FROM approval_requests
           WHERE id=$1 AND worker_id=$2 AND task_id=$3 AND run_id=$4
             AND action='social.publish' AND resource_type='marketing_content'
             AND resource_id=$5 AND status='approval_required'`,
          [approvalId, workerId, current.task_id, current.run_id, id],
        )) as Array<{ id: string }>;
        if (!approvals[0])
          throw new MarketingResearchError(
            "MARKETING_CONTENT_APPROVAL_INVALID",
            "A matching pending publishing approval is required",
          );
      } else if (next === "publish") {
        const approvals = (await manager.query(
          `SELECT id FROM approval_requests WHERE id=$1 AND status='approved'
             AND expires_at>now()`,
          [current.approval_id],
        )) as Array<{ id: string }>;
        if (!approvals[0])
          throw new MarketingResearchError(
            "MARKETING_CONTENT_APPROVAL_INVALID",
            "Publishing approval has not been granted",
          );
      } else if (next === "analytics") {
        if (!input.publicationReceipt || !input.analytics)
          throw new MarketingResearchError(
            "MARKETING_CONTENT_INVALID",
            "Publication receipt and analytics are required",
          );
        publicationReceipt = { ...input.publicationReceipt };
        analytics = { ...input.analytics };
      }
      const updated = mutationRows<ContentRow>(
        await manager.query(
          `UPDATE marketing_content_items SET stage=$3,research_run_id=$4,
             brief=$5,draft=$6,brand_report=$7::jsonb,approval_id=$8,
             publication_receipt=$9::jsonb,analytics=$10::jsonb
           WHERE id=$1 AND worker_id=$2 RETURNING ${COLUMNS}`,
          [
            id,
            workerId,
            next,
            researchRunId,
            brief,
            draft,
            brandReport ? JSON.stringify(brandReport) : null,
            approvalId,
            publicationReceipt ? JSON.stringify(publicationReceipt) : null,
            analytics ? JSON.stringify(analytics) : null,
          ],
        ),
      );
      const row = updated[0];
      if (!row) throw new Error("Marketing content update returned no row");
      await history(manager, id, next, {
        ...(researchRunId ? { researchRunId } : {}),
        ...(approvalId ? { approvalId } : {}),
      });
      return item(row);
    });
  }
}
