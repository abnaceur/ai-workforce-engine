import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  MemoryReferenceError,
  MemoryService,
  PostgresMemoryRepository,
  type MemoryTelemetryEvent,
} from "@1122/memory";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("relevance-based memory with PostgreSQL", () => {
  let containerName: string | undefined;
  let dataSource: DataSource;
  let ownerId: string;
  let otherId: string;
  let ownerTaskId: string;
  let otherTaskId: string;
  let service: MemoryService;
  let events: AnyDomainEvent[];
  let telemetry: Array<{ event: MemoryTelemetryEvent; attributes: Record<string, unknown> }>;

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = { url: postgres.connectionString, poolSize: 6 };
    dataSource = await initializeDatabase(config);
    await migrateDatabase(dataSource);
    const { digitalMarketingDomainId } = await seedSystemData(dataSource);
    const workers = (await dataSource.query(
      `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
       VALUES
         ('memory-owner', 'Memory Owner', 'Agent', $1, 'test'),
         ('memory-other', 'Memory Other', 'Agent', $1, 'test')
       RETURNING id, slug`,
      [digitalMarketingDomainId],
    )) as Array<{ id: string; slug: string }>;
    ownerId = workers.find(({ slug }) => slug === "memory-owner")?.id ?? "";
    otherId = workers.find(({ slug }) => slug === "memory-other")?.id ?? "";
    if (!ownerId || !otherId) throw new Error("memory workers were not created");
  }, 120_000);

  beforeEach(async () => {
    await dataSource.query("DELETE FROM memory_entries");
    await dataSource.query("DELETE FROM worker_events WHERE task_id IS NOT NULL");
    await dataSource.query("DELETE FROM approval_requests");
    await dataSource.query("DELETE FROM task_plan_steps");
    await dataSource.query("DELETE FROM task_plans");
    await dataSource.query("DELETE FROM task_runs");
    await dataSource.query("DELETE FROM tasks");
    const tasks = (await dataSource.query(
      `INSERT INTO tasks (worker_id, title, objective)
       VALUES
         ($1, 'Owner memory', 'Store owner memory'),
         ($2, 'Other memory', 'Store other memory')
       RETURNING id, worker_id`,
      [ownerId, otherId],
    )) as Array<{ id: string; worker_id: string }>;
    ownerTaskId = tasks.find(({ worker_id }) => worker_id === ownerId)?.id ?? "";
    otherTaskId = tasks.find(({ worker_id }) => worker_id === otherId)?.id ?? "";
    events = [];
    telemetry = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    service = new MemoryService(
      new PostgresMemoryRepository(dataSource),
      bus,
      {
        record: (event, attributes) => {
          telemetry.push({ event, attributes: { ...attributes } });
        },
      },
    );
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
  });

  it("stores provenance and rejects cross-worker task attachment", async () => {
    const memory = await service.create({
      workerId: ownerId,
      taskId: ownerTaskId,
      class: "episodic",
      source: "task-result",
      content: "The education campaign was approved after source validation.",
      importance: 0.8,
      tags: ["campaign", "education"],
      metadata: { runAttempt: 1 },
    });
    expect(memory).toMatchObject({
      workerId: ownerId,
      taskId: ownerTaskId,
      class: "episodic",
      source: "task-result",
      importance: 0.8,
    });
    expect(memory.createdAt).toBeInstanceOf(Date);
    await expect(service.get(ownerId, memory.id)).resolves.toEqual(memory);
    await expect(service.get(otherId, memory.id)).rejects.toMatchObject({
      code: "MEMORY_NOT_FOUND",
    });
    await expect(service.create({
      workerId: ownerId,
      taskId: otherTaskId,
      class: "episodic",
      source: "invalid",
      content: "Must not cross worker boundaries",
    })).rejects.toBeInstanceOf(MemoryReferenceError);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "memory.created",
      data: { memoryId: memory.id, workerId: ownerId, taskId: ownerTaskId },
    });
    expect(JSON.stringify(events)).not.toContain(memory.content);
  });

  it("ranks relevant bounded results without loading unrelated history", async () => {
    const primary = await service.create({
      workerId: ownerId,
      taskId: ownerTaskId,
      class: "semantic",
      source: "research",
      content: "AI education campaigns perform better with cited classroom evidence.",
      importance: 0.95,
      tags: ["ai", "education"],
    });
    const secondary = await service.create({
      workerId: ownerId,
      class: "episodic",
      source: "campaign-history",
      content: "An education audience responded to practical AI examples.",
      importance: 0.5,
      tags: ["education"],
    });
    await service.create({
      workerId: ownerId,
      class: "worker_profile",
      source: "profile",
      content: "The worker writes in a professional and steady voice.",
      importance: 1,
      tags: ["voice"],
    });
    await service.create({
      workerId: otherId,
      taskId: otherTaskId,
      class: "semantic",
      source: "private-other-worker",
      content: "AI education campaigns private finding.",
      importance: 1,
      tags: ["ai", "education"],
    });

    const results = await service.retrieve({
      workerId: ownerId,
      query: "AI education campaign",
      limit: 2,
    });
    expect(results.map(({ entry }) => entry.id)).toEqual([
      primary.id,
      secondary.id,
    ]);
    expect(results[0]?.relevance).toBeGreaterThan(results[1]?.relevance ?? 0);
    expect(results.every(({ entry }) => entry.workerId === ownerId)).toBe(true);
    await expect(service.retrieve({
      workerId: ownerId,
      tags: ["voice"],
      classes: ["worker_profile"],
      limit: 1,
    })).resolves.toEqual([
      expect.objectContaining({
        entry: expect.objectContaining({ source: "profile" }),
      }),
    ]);
    expect(telemetry).toEqual([
      { event: "memory.retrieved", attributes: { workerId: ownerId, resultCount: 2 } },
      { event: "memory.retrieved", attributes: { workerId: ownerId, resultCount: 1 } },
    ]);
    expect(JSON.stringify(telemetry)).not.toContain("campaign");
  });

  it("soft-deletes entries and parameterizes hostile search text", async () => {
    const memory = await service.create({
      workerId: ownerId,
      class: "domain_knowledge",
      source: "brand-guide",
      content: "Brand guidance for education content.",
      tags: ["brand"],
    });
    await expect(service.remove(ownerId, memory.id)).resolves.toMatchObject({
      id: memory.id,
      deletedAt: expect.any(Date),
    });
    await expect(service.retrieve({
      workerId: ownerId,
      query: "education",
    })).resolves.toEqual([]);
    await expect(service.retrieve({
      workerId: ownerId,
      query: "'); DROP TABLE memory_entries; --",
    })).resolves.toEqual([]);
    const tables = (await dataSource.query(
      "SELECT to_regclass('public.memory_entries') AS name",
    )) as Array<{ name: string | null }>;
    expect(tables).toEqual([{ name: "memory_entries" }]);
  });
});
