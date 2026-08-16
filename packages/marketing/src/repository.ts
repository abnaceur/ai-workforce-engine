import type { DataSource } from "typeorm";

import type {
  MarketingResearchRun,
  PersistedResearchSource,
  PreparedMarketingResearch,
  ResearchOpportunity,
} from "./contracts.js";
import { MarketingResearchError } from "./errors.js";

interface RunRow {
  readonly id: string;
  readonly created_at: Date;
  readonly completed_at: Date;
}
interface SourceRow {
  readonly id: string;
  readonly canonical_url: string;
}
interface OpportunityRow {
  readonly id: string;
}

function mutationRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Marketing research mutation returned invalid data");
  return (
    Array.isArray(result[0]) && typeof result[1] === "number"
      ? result[0]
      : result
  ) as Row[];
}

export class PostgresMarketingResearchRepository {
  constructor(private readonly source: DataSource) {}

  async targetCount(workerId: string): Promise<number | undefined> {
    const rows = (await this.source.query(
      `SELECT (target->>'value')::numeric AS value
       FROM workers w
       JOIN domains d ON d.id=w.domain_id AND d.deleted_at IS NULL
       CROSS JOIN LATERAL jsonb_array_elements(d.targets) target
       WHERE w.id=$1 AND w.deleted_at IS NULL
         AND target->>'metric'='content-opportunities'
         AND target->>'enabled'='true'
       LIMIT 1`,
      [workerId],
    )) as Array<{ value: string }>;
    const value = Number(rows[0]?.value);
    return Number.isInteger(value) && value >= 1 && value <= 20
      ? value
      : undefined;
  }

  async save(
    prepared: PreparedMarketingResearch,
  ): Promise<MarketingResearchRun> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const workers = (await manager.query(
        `SELECT w.id FROM workers w
         JOIN domains d ON d.id=w.domain_id AND d.deleted_at IS NULL
         WHERE w.id=$1 AND w.deleted_at IS NULL
           AND d.slug='digital-marketing' FOR UPDATE OF w`,
        [prepared.request.workerId],
      )) as Array<{ id: string }>;
      if (!workers[0])
        throw new MarketingResearchError(
          "MARKETING_RESEARCH_WORKER_INVALID",
          "Marketing research requires an active Digital Marketing worker",
        );
      if (prepared.request.taskId) {
        const tasks = (await manager.query(
          `SELECT id FROM tasks WHERE id=$1 AND worker_id=$2`,
          [prepared.request.taskId, prepared.request.workerId],
        )) as Array<{ id: string }>;
        if (!tasks[0])
          throw new MarketingResearchError(
            "MARKETING_RESEARCH_TASK_INVALID",
            "The related task does not belong to the research worker",
          );
      }
      const runs = mutationRows<RunRow>(
        await manager.query(
          `INSERT INTO marketing_research_runs
             (worker_id,task_id,objective,target_count,minimum_relevance,
              status,reasoning_summary,completed_at)
           VALUES ($1,$2,$3,$4,$5,'completed',$6,now())
           RETURNING id,created_at,completed_at`,
          [
            prepared.request.workerId,
            prepared.request.taskId ?? null,
            prepared.request.objective,
            prepared.request.targetCount,
            prepared.request.minimumRelevance,
            prepared.reasoningSummary,
          ],
        ),
      );
      const run = runs[0];
      if (!run) throw new Error("Marketing research run was not created");

      const sources: PersistedResearchSource[] = [];
      const sourceIds = new Map<string, string>();
      for (const source of prepared.sources) {
        const rows = mutationRows<SourceRow>(
          await manager.query(
            `INSERT INTO marketing_research_sources
               (run_id,url,canonical_url,title,excerpt,published_at,
                retrieved_at,confidence,content_hash)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             RETURNING id,canonical_url`,
            [
              run.id,
              source.url,
              source.canonicalUrl,
              source.title,
              source.excerpt,
              source.publishedAt ?? null,
              source.retrievedAt,
              source.confidence,
              source.contentHash,
            ],
          ),
        );
        const row = rows[0];
        if (!row) throw new Error("Marketing research source was not created");
        sourceIds.set(row.canonical_url, row.id);
        sources.push(Object.freeze({ ...source, id: row.id }));
      }

      const opportunities: ResearchOpportunity[] = [];
      for (const opportunity of prepared.opportunities) {
        const rows = mutationRows<OpportunityRow>(
          await manager.query(
            `INSERT INTO marketing_research_opportunities
               (run_id,title,summary,mapping,relevance_score,
                opportunity_score,reasoning_summary)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [
              run.id,
              opportunity.title,
              opportunity.summary,
              opportunity.mapping,
              opportunity.relevanceScore,
              opportunity.opportunityScore,
              opportunity.reasoningSummary,
            ],
          ),
        );
        const row = rows[0];
        if (!row)
          throw new Error("Marketing research opportunity was not created");
        const linkedIds = opportunity.sourceCanonicalUrls.map((url) => {
          const id = sourceIds.get(url);
          if (!id) throw new Error("Opportunity lost its evidence source");
          return id;
        });
        for (const sourceId of linkedIds)
          await manager.query(
            `INSERT INTO marketing_opportunity_sources
               (opportunity_id,source_id) VALUES ($1,$2)`,
            [row.id, sourceId],
          );
        opportunities.push(
          Object.freeze({
            id: row.id,
            title: opportunity.title,
            summary: opportunity.summary,
            mapping: opportunity.mapping,
            relevanceScore: opportunity.relevanceScore,
            opportunityScore: opportunity.opportunityScore,
            reasoningSummary: opportunity.reasoningSummary,
            sourceIds: Object.freeze(linkedIds),
          }),
        );
      }
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type,actor_id,worker_id,action,resource_type,resource_id,
            task_id,result,metadata)
         VALUES ('worker',$1::text,$1::uuid,'marketing.research.complete',
                 'marketing_research_run',$2,$3,'success',$4::jsonb)`,
        [
          prepared.request.workerId,
          run.id,
          prepared.request.taskId ?? null,
          JSON.stringify({
            sourceCount: sources.length,
            opportunityCount: opportunities.length,
            targetCount: prepared.request.targetCount,
          }),
        ],
      );
      return Object.freeze({
        id: run.id,
        workerId: prepared.request.workerId,
        ...(prepared.request.taskId ? { taskId: prepared.request.taskId } : {}),
        objective: prepared.request.objective,
        targetCount: prepared.request.targetCount,
        minimumRelevance: prepared.request.minimumRelevance,
        status: "completed" as const,
        reasoningSummary: prepared.reasoningSummary,
        sources: Object.freeze(sources),
        opportunities: Object.freeze(opportunities),
        createdAt: run.created_at,
        completedAt: run.completed_at,
      });
    });
  }
}
