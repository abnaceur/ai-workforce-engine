import { randomUUID } from "node:crypto";
import {
  PostgresPermissionPolicyRepository,
  PostgresToolAuthorizer,
} from "@1122/auth";

import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  withTransaction,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus } from "@1122/events";
import {
  PostgresToolAuditStore,
  ToolExecutor,
  ToolPermissionError,
  ToolRegistry,
} from "@1122/tools";
import { PostgresWorkspaceFileRepository } from "@1122/workspace";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("PostgreSQL persistence foundation", () => {
  let containerName: string | undefined;
  let dataSource: DataSource | undefined;

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = {
      url: postgres.connectionString,
      poolSize: 4,
    };
    dataSource = await initializeDatabase(config);
    await migrateDatabase(dataSource);
    await migrateDatabase(dataSource);
  }, 120_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
  });

  it("applies the complete initial migration to an isolated real database", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const rows = (await source.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `)) as Array<{ table_name: string }>;

    expect(rows.map(({ table_name }) => table_name)).toEqual(
      expect.arrayContaining([
        "audit_logs",
        "approval_requests",
        "avatar_versions",
        "avatars",
        "conversation_attachments",
        "conversation_messages",
        "conversation_participants",
        "conversation_tool_calls",
        "conversations",
        "domain_versions",
        "domains",
        "meeting_sessions",
        "memory_entries",
        "knowledge_chunks",
        "knowledge_resources",
        "marketing_opportunity_sources",
        "marketing_content_items",
        "marketing_content_stage_history",
        "marketing_research_opportunities",
        "marketing_research_runs",
        "marketing_research_sources",
        "media_inbox_items",
        "media_short_outputs",
        "schedule_runs",
        "permission_policies",
        "schema_migrations",
        "skills",
        "task_plan_steps",
        "task_plans",
        "task_runs",
        "tasks",
        "tools",
        "worker_events",
        "worker_readiness_checks",
        "worker_recruitments",
        "worker_remote_servers",
        "worker_schedules",
        "worker_template_versions",
        "worker_templates",
        "worker_skills",
        "worker_tools",
        "workers",
        "workstations",
        "workspace_files",
      ]),
    );

    const migrations = (await source.query(
      "SELECT name FROM schema_migrations ORDER BY id",
    )) as Array<{ name: string }>;
    expect(migrations).toEqual([
      { name: "InitialWorkforceSchema1722000000000" },
      { name: "DomainVersioning1722000001000" },
      { name: "SkillDefinitions1722000002000" },
      { name: "PermissionPolicies1722000003000" },
      { name: "WorkspaceFiles1722000004000" },
      { name: "TaskEngine1722000005000" },
      { name: "TaskPlanning1722000006000" },
      { name: "ApprovalRequests1722000007000" },
      { name: "MemoryRetrieval1722000008000" },
      { name: "Conversations1722000009000" },
      { name: "KnowledgeBase1722000010000" },
      { name: "AvatarRegistry1722000011000" },
      { name: "Recruitment1722000012000" },
      { name: "WorkerTemplates1722000013000" },
      { name: "DomainOperatingConfiguration1722000014000" },
      { name: "MarketingResearch1722000015000" },
      { name: "MarketingContent1722000016000" },
      { name: "MediaInbox1722000017000" },
      { name: "Scheduling1722000018000" },
      { name: "WorkerRemoteServers1722000019000" },
      { name: "WorkerLanguages1722000020000" },
      { name: "WorkerEnvironments1722000021000" },
    ]);
  });

  it("persists file provenance and enforces worker/task ownership", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");
    const { digitalMarketingDomainId } = await seedSystemData(source);
    const workerRows = (await source.query(
      `
        INSERT INTO workers (
          slug, name, role, domain_id, runtime_profile_id
        ) VALUES
          ('workspace-owner', 'Workspace Owner', 'Agent', $1, 'test'),
          ('workspace-other', 'Workspace Other', 'Agent', $1, 'test')
        RETURNING id, slug
      `,
      [digitalMarketingDomainId],
    )) as Array<{ id: string; slug: string }>;
    const ownerId = workerRows.find(
      ({ slug }) => slug === "workspace-owner",
    )?.id;
    const otherId = workerRows.find(
      ({ slug }) => slug === "workspace-other",
    )?.id;
    if (!ownerId || !otherId) throw new Error("test workers were not created");
    const taskRows = (await source.query(
      `INSERT INTO tasks (worker_id, title, objective)
       VALUES ($1, 'Create output', 'Create a registered workspace output')
       RETURNING id`,
      [ownerId],
    )) as Array<{ id: string }>;
    const taskId = taskRows[0]?.id;
    if (!taskId) throw new Error("test task was not created");

    const repository = new PostgresWorkspaceFileRepository(source);
    const input = {
      workerId: ownerId,
      taskId,
      path: "/workspace/output/campaign.json",
      creator: { type: "tool" as const, id: "content-writer-v1" },
      source: "task-output",
      mediaType: "application/json",
      sizeBytes: 17,
      sha256: "a".repeat(64),
      metadata: { taskRunId: "run-1" },
    };
    const file = await repository.register(input);
    expect(file).toMatchObject(input);
    expect(file.createdAt).toBeInstanceOf(Date);
    await expect(repository.findByPath(ownerId, input.path)).resolves.toEqual(
      file,
    );
    await expect(
      repository.list({ workerId: ownerId, taskId }),
    ).resolves.toEqual([file]);
    await expect(repository.register(input)).rejects.toMatchObject({
      code: "WORKSPACE_FILE_CONFLICT",
    });
    await expect(
      repository.register({
        ...input,
        workerId: otherId,
        path: "/workspace/output/cross-worker.json",
      }),
    ).rejects.toMatchObject({ code: "WORKSPACE_FILE_REFERENCE_INVALID" });

    await expect(repository.remove(ownerId, file.id)).resolves.toBe(true);
    await expect(
      repository.findById(ownerId, file.id),
    ).resolves.toBeUndefined();
    await expect(repository.register(input)).resolves.toMatchObject({
      path: input.path,
      workerId: ownerId,
    });
  });

  it("seeds system data idempotently", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const first = await seedSystemData(source);
    const second = await seedSystemData(source);
    const rows = (await source.query(
      "SELECT id, version FROM domains WHERE slug = $1 AND deleted_at IS NULL",
      ["digital-marketing"],
    )) as Array<{ id: string; version: number }>;

    expect(second.digitalMarketingDomainId).toBe(
      first.digitalMarketingDomainId,
    );
    expect(second.mounirAvatarId).toBe(first.mounirAvatarId);
    expect(second.digitalMarketingTemplateId).toBe(
      first.digitalMarketingTemplateId,
    );
    expect(rows).toEqual([{ id: first.digitalMarketingDomainId, version: 1 }]);
    const versions = (await source.query(
      "SELECT version FROM domain_versions WHERE domain_id = $1",
      [first.digitalMarketingDomainId],
    )) as Array<{ version: number }>;
    expect(versions).toEqual([{ version: 1 }]);
    expect(
      await source.query("SELECT id,current_version FROM avatars WHERE id=$1", [
        first.mounirAvatarId,
      ]),
    ).toEqual([{ id: "mounir", current_version: "3.0.0" }]);
    expect(
      await source.query(
        "SELECT version,license FROM avatar_versions WHERE avatar_id=$1",
        [first.mounirAvatarId],
      ),
    ).toEqual([{ version: "3.0.0", license: "MIT" }]);
    expect(
      await source.query(
        `SELECT slug, role, version FROM worker_templates
         WHERE id = $1 AND deleted_at IS NULL`,
        [first.digitalMarketingTemplateId],
      ),
    ).toEqual([
      {
        slug: "digital-marketing-agent",
        role: "Digital Marketing Agent",
        version: 1,
      },
    ]);
    expect(
      await source.query(
        `SELECT version FROM worker_template_versions
         WHERE template_id = $1`,
        [first.digitalMarketingTemplateId],
      ),
    ).toEqual([{ version: 1 }]);
    expect(
      await source.query(
        `SELECT responsibilities, targets FROM domains WHERE id = $1`,
        [first.digitalMarketingDomainId],
      ),
    ).toEqual([
      {
        responsibilities: [
          "Research AI trends",
          "Research topics relevant to 1122",
          "Develop content ideas",
          "Plan campaigns",
          "Prepare social posts",
          "Generate visual briefs",
          "Process video",
          "Review campaign analytics",
        ],
        targets: [
          {
            metric: "content-opportunities",
            value: 3,
            period: "day",
            enabled: true,
          },
        ],
      },
    ]);
  });

  it("enforces foreign keys, unique active slugs, and value constraints", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");
    const { digitalMarketingDomainId } = await seedSystemData(source);

    await source.query(
      `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        "mounir",
        "Mounir",
        "Digital Marketing Agent",
        digitalMarketingDomainId,
        "codex-default",
      ],
    );

    await expect(
      source.query(
        `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          "mounir",
          "Duplicate",
          "Agent",
          digitalMarketingDomainId,
          "codex-default",
        ],
      ),
    ).rejects.toMatchObject({ code: "23505" });

    await expect(
      source.query(
        `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
         VALUES ($1, $2, $3, $4, $5)`,
        ["orphan", "Orphan", "Agent", randomUUID(), "codex-default"],
      ),
    ).rejects.toMatchObject({ code: "23503" });

    await expect(
      source.query(
        `INSERT INTO tasks (worker_id, title, objective, priority)
         SELECT id, 'Invalid priority', 'Must fail', 101 FROM workers WHERE slug = 'mounir'`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rolls back all writes when a transaction fails", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    await expect(
      withTransaction(source, async (manager) => {
        await manager.query(
          `INSERT INTO domains (slug, name, description)
           VALUES ($1, $2, $3)`,
          ["rollback-domain", "Rollback Domain", "Must not persist"],
        );
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const rows = (await source.query(
      "SELECT id FROM domains WHERE slug = 'rollback-domain'",
    )) as unknown[];
    expect(rows).toHaveLength(0);
  });

  it("allows a soft-deleted mutable definition to be replaced", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    await source.query(
      `INSERT INTO domains (slug, name, description)
       VALUES ('temporary-domain', 'Temporary Domain', 'Version one')`,
    );
    await source.query(
      "UPDATE domains SET deleted_at = now() WHERE slug = 'temporary-domain'",
    );
    await source.query(
      `INSERT INTO domains (slug, name, description)
       VALUES ('temporary-domain', 'Temporary Domain', 'Replacement')`,
    );

    const rows = (await source.query(
      "SELECT deleted_at FROM domains WHERE slug = 'temporary-domain' ORDER BY created_at",
    )) as Array<{ deleted_at: Date | null }>;
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ deleted_at }) => deleted_at === null)).toHaveLength(
      1,
    );
  });

  it("updates timestamps automatically while preserving creation time", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const before = (await source.query(
      "SELECT created_at, updated_at FROM domains WHERE slug = 'digital-marketing'",
    )) as Array<{ created_at: Date; updated_at: Date }>;
    await source.query(
      "UPDATE domains SET description = description || ' ' WHERE slug = 'digital-marketing'",
    );
    const after = (await source.query(
      "SELECT created_at, updated_at FROM domains WHERE slug = 'digital-marketing'",
    )) as Array<{ created_at: Date; updated_at: Date }>;

    expect(after[0]?.created_at.getTime()).toBe(
      before[0]?.created_at.getTime(),
    );
    expect(after[0]?.updated_at.getTime()).toBeGreaterThanOrEqual(
      before[0]?.updated_at.getTime() ?? 0,
    );
  });

  it("records redacted success and failure audits for real tool executions", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");
    const { digitalMarketingDomainId } = await seedSystemData(source);
    const workers = (await source.query(
      `
        INSERT INTO workers (
          slug, name, role, domain_id, runtime_profile_id, status
        )
        VALUES (
          'tool-audit-worker', 'Tool Audit', 'Test Agent', $1, 'test', 'working'
        )
        RETURNING id
      `,
      [digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    const workerId = workers[0]?.id;
    if (!workerId) throw new Error("worker insert did not return an id");
    const tasks = (await source.query(
      `
        INSERT INTO tasks (worker_id, title, objective, status)
        VALUES ($1, 'Audit tools', 'Verify tool audit persistence', 'running')
        RETURNING id
      `,
      [workerId],
    )) as Array<{ id: string }>;
    const taskId = tasks[0]?.id;
    if (!taskId) throw new Error("task insert did not return an id");

    const registry = new ToolRegistry();
    let successfulAdapterCalls = 0;
    registry.register({
      name: "research.read",
      description: "Read verified research",
      permissions: ["browser.navigate"],
      async execute() {
        successfulAdapterCalls += 1;
        return { output: "verified" };
      },
    });
    registry.register({
      name: "research.fail",
      description: "Exercise failure auditing",
      permissions: ["browser.navigate"],
      async execute() {
        throw new TypeError("sensitive-provider-message");
      },
    });
    const toolRows = (await source.query(
      `
        INSERT INTO tools (
          slug, name, description, version, permissions, input_schema
        )
        VALUES
          ('research.read', 'Research Read', 'Read research', 1, $1::jsonb, '{}'::jsonb),
          ('research.fail', 'Research Fail', 'Fail research', 1, $1::jsonb, '{}'::jsonb)
        RETURNING id
      `,
      [JSON.stringify(["browser.navigate"])],
    )) as Array<{ id: string }>;
    for (const tool of toolRows)
      await source.query(
        `
          INSERT INTO worker_tools (worker_id, tool_id, permissions)
          VALUES ($1, $2, $3::jsonb)
        `,
        [workerId, tool.id, JSON.stringify(["browser.navigate"])],
      );
    const policies = new PostgresPermissionPolicyRepository(source);
    await policies.set("platform", undefined, "browser.navigate", "allow");
    await policies.set("worker", workerId, "browser.navigate", "allow");
    const executor = new ToolExecutor(
      registry,
      new PostgresToolAuthorizer(source),
      new PostgresToolAuditStore(source),
      new InMemoryEventBus(),
    );
    const context = {
      workerId,
      taskId,
      runId: randomUUID(),
      signal: new AbortController().signal,
    };
    await expect(
      executor.execute("research.read", { token: "sensitive-input" }, context),
    ).resolves.toMatchObject({ output: "verified" });
    await expect(
      executor.execute("research.fail", { token: "sensitive-input" }, context),
    ).rejects.toBeInstanceOf(TypeError);

    const audits = (await source.query(
      `
        SELECT action, resource_id, result, metadata
        FROM audit_logs
        WHERE worker_id = $1 AND task_id = $2
        ORDER BY created_at, id
      `,
      [workerId, taskId],
    )) as Array<{
      action: string;
      resource_id: string;
      result: string;
      metadata: Record<string, unknown>;
    }>;
    expect(audits).toHaveLength(2);
    expect(
      audits.map(({ action, resource_id, result }) => ({
        action,
        resource_id,
        result,
      })),
    ).toEqual([
      {
        action: "tool.execute",
        resource_id: "research.read",
        result: "success",
      },
      {
        action: "tool.execute",
        resource_id: "research.fail",
        result: "failure",
      },
    ]);
    expect(audits[1]?.metadata.errorClass).toBe("TypeError");
    expect(JSON.stringify(audits)).not.toContain("sensitive");

    await policies.set("task", taskId, "browser.navigate", "deny");
    await expect(
      executor.execute("research.read", {}, context),
    ).rejects.toBeInstanceOf(ToolPermissionError);
    await policies.set("task", taskId, "browser.navigate", "allow");
    await policies.remove("worker", workerId, "browser.navigate");
    await expect(
      executor.execute("research.read", {}, context),
    ).rejects.toBeInstanceOf(ToolPermissionError);
    expect(successfulAdapterCalls).toBe(1);
    const deniedAudits = (await source.query(
      `
        SELECT result FROM audit_logs
        WHERE worker_id = $1 AND task_id = $2 AND result = 'denied'
      `,
      [workerId, taskId],
    )) as Array<{ result: string }>;
    expect(deniedAudits).toHaveLength(2);
  });
});
