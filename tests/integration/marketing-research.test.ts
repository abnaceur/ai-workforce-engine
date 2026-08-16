import { createApiApplication } from "../../apps/api/src/application.js";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import type { MarketingResearchRun } from "@1122/marketing";
import { ApprovalService, PostgresApprovalRepository } from "@1122/approvals";
import { InMemoryEventBus } from "@1122/events";
import type { INestApplication } from "@nestjs/common";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("Mounir marketing research API", () => {
  let source: DataSource | undefined;
  let app: INestApplication | undefined;
  let containerName: string | undefined;
  let baseUrl = "";
  let workerId = "";
  let otherWorkerId = "";
  let otherTaskId = "";
  let taskId = "";
  let runId = "";
  let approvals!: ApprovalService;

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 4,
    } satisfies DatabaseConfig);
    await migrateDatabase(source);
    const seed = await seedSystemData(source);
    const support = (await source.query(
      `INSERT INTO domains
         (slug,name,description,objectives,constraints,policies,
          responsibilities,targets)
       VALUES ('support-research-test','Support','Support domain','[]','[]','[]','[]','[]')
       RETURNING id`,
    )) as Array<{ id: string }>;
    const workers = (await source.query(
      `INSERT INTO workers
         (slug,name,role,domain_id,runtime_profile_id,status)
       VALUES
         ('mounir-research','Mounir','Digital Marketing Agent',$1,'codex-default','ready'),
         ('support-research','Support','Support Agent',$2,'codex-default','ready')
       RETURNING id,slug`,
      [seed.digitalMarketingDomainId, support[0]?.id],
    )) as Array<{ id: string; slug: string }>;
    workerId = workers.find(({ slug }) => slug === "mounir-research")?.id ?? "";
    otherWorkerId =
      workers.find(({ slug }) => slug === "support-research")?.id ?? "";
    const tasks = (await source.query(
      `INSERT INTO tasks (worker_id,title,objective,status)
       VALUES
         ($1,'Support task','Must not cross worker boundary','running'),
         ($2,'Marketing content','Prepare approved campaign content','running')
       RETURNING id,worker_id`,
      [otherWorkerId, workerId],
    )) as Array<{ id: string; worker_id: string }>;
    otherTaskId =
      tasks.find(({ worker_id }) => worker_id === otherWorkerId)?.id ?? "";
    taskId = tasks.find(({ worker_id }) => worker_id === workerId)?.id ?? "";
    const runs = (await source.query(
      `INSERT INTO task_runs
         (task_id,attempt,status,runtime_provider,runtime_profile_version,started_at)
       VALUES ($1,1,'running','test','v1',now()) RETURNING id`,
      [taskId],
    )) as Array<{ id: string }>;
    runId = runs[0]?.id ?? "";
    approvals = new ApprovalService(
      new PostgresApprovalRepository(source),
      new InMemoryEventBus(),
    );
    app = await createApiApplication(source, { logger: false });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (source?.isInitialized) await source.destroy();
    await stopTestPostgres(containerName);
  });

  async function post(id: string, body: unknown): Promise<Response> {
    return fetch(`${baseUrl}/workers/${id}/marketing/research`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  const evidence = [
    {
      url: "https://example.com/ai-education?utm_source=feed",
      title: "AI education research",
      excerpt: "AI education programs present an opportunity for 1122.",
      publishedAt: "2026-08-15T00:00:00.000Z",
      retrievedAt: "2026-08-16T00:00:00.000Z",
      confidence: 0.9,
    },
    {
      url: "https://example.com/ai-education?utm_campaign=duplicate",
      title: "Duplicate",
      excerpt: "This canonical duplicate is excluded.",
      confidence: 0.5,
    },
  ];

  it("persists source-grounded opportunities, reasoning, evidence links, and audit", async () => {
    const response = await post(workerId, {
      objective: "Research AI education opportunities for 1122",
      minimumRelevance: 0.15,
      sources: evidence,
    });
    expect(response.status).toBe(201);
    const run = (await response.json()) as MarketingResearchRun;
    expect(run).toMatchObject({
      workerId,
      status: "completed",
      targetCount: 3,
    });
    expect(run.sources).toHaveLength(1);
    expect(run.opportunities).toHaveLength(1);
    expect(run.opportunities[0]?.sourceIds).toEqual([run.sources[0]?.id]);
    expect(run.reasoningSummary).toContain(
      "canonical and content deduplication",
    );
    expect(
      await source?.query(
        `SELECT count(*)::int AS count FROM marketing_opportunity_sources mos
         JOIN marketing_research_opportunities o ON o.id=mos.opportunity_id
         WHERE o.run_id=$1`,
        [run.id],
      ),
    ).toEqual([{ count: 1 }]);
    expect(
      await source?.query(
        `SELECT action,result,metadata FROM audit_logs
         WHERE resource_id=$1`,
        [run.id],
      ),
    ).toEqual([
      {
        action: "marketing.research.complete",
        result: "success",
        metadata: { sourceCount: 1, opportunityCount: 1, targetCount: 3 },
      },
    ]);
  });

  it("rejects non-marketing workers, cross-worker tasks, and malformed evidence", async () => {
    expect(
      (
        await post(otherWorkerId, {
          objective: "Research AI",
          sources: evidence,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(workerId, {
          taskId: otherTaskId,
          objective: "Research AI",
          sources: evidence,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(workerId, {
          objective: "Research AI",
          sources: [
            { url: "file:///etc/passwd", title: "Host", excerpt: "No" },
          ],
        })
      ).status,
    ).toBe(400);
  });

  it("advances all content types through brand validation and approval-gated publishing", async () => {
    const researchResponse = await post(workerId, {
      taskId,
      objective: "Research AI education opportunities for 1122",
      sources: evidence,
    });
    const research = (await researchResponse.json()) as MarketingResearchRun;
    for (const type of [
      "text_post",
      "image_post",
      "short_video",
      "long_form_video",
    ]) {
      const createdResponse = await fetch(
        `${baseUrl}/workers/${workerId}/marketing/content`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            taskId,
            runId,
            type,
            title: `${type} campaign`,
            idea: "Translate the strongest research opportunity into content",
          }),
        },
      );
      expect(createdResponse.status).toBe(201);
      let content = (await createdResponse.json()) as {
        id: string;
        stage: string;
        brandReport?: { passed: boolean };
      };
      const advance = async (body: Record<string, unknown>) => {
        const response = await fetch(
          `${baseUrl}/workers/${workerId}/marketing/content/${content.id}/advance`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
        );
        const result = (await response.json()) as typeof content;
        return { response, result };
      };
      ({ result: content } = await advance({
        expectedStage: "idea",
        researchRunId: research.id,
      }));
      ({ result: content } = await advance({
        expectedStage: "research",
        brief: "Use the cited AI education opportunity for 1122 audiences.",
      }));
      ({ result: content } = await advance({
        expectedStage: "brief",
        draft:
          "1122 helps teams explore evidence-backed AI learning opportunities.",
      }));
      ({ result: content } = await advance({ expectedStage: "draft" }));
      expect(content).toMatchObject({
        stage: "brand_validation",
        brandReport: { passed: true },
      });
      const approval = await approvals.request({
        workerId,
        taskId,
        runId,
        action: "social.publish",
        resourceType: "marketing_content",
        resourceId: content.id,
        reason: "Publish reviewed marketing content",
        requestSummary: { type },
      });
      ({ result: content } = await advance({
        expectedStage: "brand_validation",
        approvalId: approval.id,
      }));
      const blocked = await advance({ expectedStage: "approval" });
      expect(blocked.response.status).toBe(409);
      await approvals.approve(approval.id, { operatorId: "operator-test" });
      ({ result: content } = await advance({ expectedStage: "approval" }));
      expect(content.stage).toBe("publish");
      ({ result: content } = await advance({
        expectedStage: "publish",
        publicationReceipt: { provider: "sandbox", externalId: `${type}-1` },
        analytics: { impressions: 12 },
      }));
      expect(content.stage).toBe("analytics");
    }
    expect(
      await source?.query(
        `SELECT type,stage FROM marketing_content_items ORDER BY type`,
      ),
    ).toEqual([
      { type: "text_post", stage: "analytics" },
      { type: "image_post", stage: "analytics" },
      { type: "short_video", stage: "analytics" },
      { type: "long_form_video", stage: "analytics" },
    ]);
    expect(
      await source?.query(
        `SELECT count(*)::int AS count FROM marketing_content_stage_history`,
      ),
    ).toEqual([{ count: 32 }]);
  });
});
