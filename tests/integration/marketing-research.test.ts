import { createApiApplication } from "../../apps/api/src/application.js";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import type { MarketingResearchRun } from "@1122/marketing";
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
      `INSERT INTO tasks (worker_id,title,objective)
       VALUES ($1,'Support task','Must not cross worker boundary') RETURNING id`,
      [otherWorkerId],
    )) as Array<{ id: string }>;
    otherTaskId = tasks[0]?.id ?? "";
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
});
