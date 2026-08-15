import { randomUUID } from "node:crypto";
import {
  DuplicateTaskIdempotencyError,
  InvalidTaskStateError,
  PostgresTaskRepository,
  TaskReferenceError,
  TaskRunNotFoundError,
  TaskService,
} from "@1122/task-core";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("task engine with PostgreSQL", () => {
  let containerName: string | undefined;
  let dataSource: DataSource;
  let repository: PostgresTaskRepository;
  let service: TaskService;
  let ownerId: string;
  let otherId: string;
  let delivered: AnyDomainEvent[];

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = {
      url: postgres.connectionString,
      poolSize: 8,
    };
    dataSource = await initializeDatabase(config);
    await migrateDatabase(dataSource);
    const { digitalMarketingDomainId } = await seedSystemData(dataSource);
    const workers = (await dataSource.query(
      `INSERT INTO workers (
         slug, name, role, domain_id, runtime_profile_id, status
       ) VALUES
         ('task-owner', 'Task Owner', 'Agent', $1, 'test-runtime', 'idle'),
         ('task-other', 'Task Other', 'Agent', $1, 'test-runtime', 'idle')
       RETURNING id, slug`,
      [digitalMarketingDomainId],
    )) as Array<{ id: string; slug: string }>;
    ownerId = workers.find(({ slug }) => slug === "task-owner")?.id ?? "";
    otherId = workers.find(({ slug }) => slug === "task-other")?.id ?? "";
    if (!ownerId || !otherId) throw new Error("task test workers were not created");
  }, 120_000);

  beforeEach(async () => {
    await dataSource.query("DELETE FROM worker_events WHERE task_id IS NOT NULL");
    await dataSource.query("DELETE FROM task_runs");
    await dataSource.query("DELETE FROM tasks");
    repository = new PostgresTaskRepository(dataSource);
    delivered = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      delivered.push(event);
    });
    service = new TaskService(repository, bus);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await stopTestPostgres(containerName);
  });

  it("creates, queues, retrieves, lists, and scopes idempotency by worker", async () => {
    const task = await service.create({
      workerId: ownerId,
      title: " Research AI trends ",
      objective: " Find three sourced opportunities ",
      input: { audience: "education" },
      priority: 80,
      idempotencyKey: "daily-research-2026-08-15",
    });
    expect(task).toMatchObject({
      workerId: ownerId,
      title: "Research AI trends",
      objective: "Find three sourced opportunities",
      input: { audience: "education" },
      priority: 80,
      status: "queued",
    });
    await expect(service.get(task.id)).resolves.toEqual(task);
    await expect(service.list(ownerId)).resolves.toEqual([task]);
    expect(delivered.map(({ type }) => type)).toEqual(["task.created"]);

    await expect(service.queue({
      workerId: ownerId,
      title: "Duplicate",
      objective: "Must conflict",
      idempotencyKey: "daily-research-2026-08-15",
    })).rejects.toBeInstanceOf(DuplicateTaskIdempotencyError);
    await expect(service.queue({
      workerId: otherId,
      title: "Same external key",
      objective: "Allowed for another worker",
      idempotencyKey: "daily-research-2026-08-15",
    })).resolves.toMatchObject({ workerId: otherId });
    await expect(service.queue({
      workerId: otherId,
      parentTaskId: task.id,
      title: "Cross-worker child",
      objective: "Must fail",
    })).rejects.toBeInstanceOf(TaskReferenceError);
  });

  it("claims, starts, waits, resumes, and completes one persisted attempt", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Campaign",
      objective: "Prepare campaign",
    });
    const claimed = await service.claim(task.id, {
      runtimeProvider: "deterministic",
      runtimeProfileVersion: "test-v1",
      contextSnapshot: { domainVersion: 1 },
    });
    expect(claimed).toMatchObject({
      task: { status: "running" },
      run: { status: "pending", attempt: 1 },
    });
    expect(
      delivered.find(({ type }) => type === "task.claimed")?.correlation,
    ).toMatchObject({
      workerId: ownerId,
      taskId: task.id,
      runId: claimed.run.id,
    });
    const running = await service.run(task.id, claimed.run.id);
    expect(running.run).toMatchObject({ status: "running" });
    expect(running.run.startedAt).toBeInstanceOf(Date);
    const waiting = await service.wait(task.id, claimed.run.id, "Operator input");
    expect(waiting).toMatchObject({
      task: { status: "waiting" },
      run: { status: "waiting" },
    });
    const resumed = await service.resume(task.id, claimed.run.id);
    expect(resumed).toMatchObject({
      task: { status: "running" },
      run: { status: "running" },
    });
    const completed = await service.complete(task.id, claimed.run.id, {
      posts: 3,
    });
    expect(completed).toMatchObject({
      task: { status: "completed" },
      run: { status: "completed", output: { posts: 3 } },
    });
    expect(completed.task.completedAt).toBeInstanceOf(Date);
    expect(completed.run.finishedAt).toBeInstanceOf(Date);
    await expect(
      service.complete(task.id, claimed.run.id, { posts: 4 }),
    ).rejects.toBeInstanceOf(InvalidTaskStateError);

    const rows = (await dataSource.query(
      `SELECT type FROM worker_events WHERE task_id = $1 ORDER BY sequence`,
      [task.id],
    )) as Array<{ type: string }>;
    expect(rows.map(({ type }) => type)).toEqual([
      "task.created",
      "task.claimed",
      "task.started",
      "task.waiting",
      "task.resumed",
      "task.completed",
    ]);
  });

  it("fails, retries, and increments attempts without losing prior run state", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Retry task",
      objective: "Recover after failure",
    });
    const first = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    const failed = await service.fail(task.id, first.run.id, {
      error: { code: "NETWORK", category: "NETWORK", retryable: true },
    });
    expect(failed).toMatchObject({
      task: { status: "failed" },
      run: {
        status: "failed",
        error: { code: "NETWORK", retryable: true },
      },
    });
    const retried = await service.retry(task.id);
    expect(retried).toMatchObject({ status: "queued" });
    expect(retried.completedAt).toBeUndefined();
    const second = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    expect(second.run.attempt).toBe(2);
    await service.run(task.id, second.run.id);
    await service.complete(task.id, second.run.id, { recovered: true });

    const runs = (await dataSource.query(
      `SELECT attempt, status, error, output FROM task_runs
       WHERE task_id = $1 ORDER BY attempt`,
      [task.id],
    )) as Array<Record<string, unknown>>;
    expect(runs).toEqual([
      expect.objectContaining({ attempt: 1, status: "failed" }),
      expect.objectContaining({
        attempt: 2,
        status: "completed",
        output: { recovered: true },
      }),
    ]);
  });

  it("cancels queued and claimed tasks and rejects a mismatched run", async () => {
    const queued = await service.queue({
      workerId: ownerId,
      title: "Cancel queued",
      objective: "Cancel before claim",
    });
    await expect(service.cancel(queued.id)).resolves.toMatchObject({
      status: "cancelled",
    });
    const active = await service.queue({
      workerId: ownerId,
      title: "Cancel active",
      objective: "Cancel after claim",
    });
    const claim = await service.claim(active.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await expect(service.run(active.id, randomUUID())).rejects.toBeInstanceOf(
      TaskRunNotFoundError,
    );
    await expect(service.cancel(active.id)).resolves.toMatchObject({
      status: "cancelled",
    });
    const runRows = (await dataSource.query(
      "SELECT status FROM task_runs WHERE id = $1",
      [claim.run.id],
    )) as Array<{ status: string }>;
    expect(runRows).toEqual([{ status: "cancelled" }]);
  });

  it("serializes concurrent claims so only one active run can exist", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Concurrent claim",
      objective: "Only one claimant wins",
    });
    const claimInput = {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    };
    const claims = await Promise.allSettled([
      service.claim(task.id, claimInput),
      service.claim(task.id, claimInput),
    ]);
    expect(claims.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    const rejected = claims.find(({ status }) => status === "rejected");
    expect(rejected).toMatchObject({
      status: "rejected",
      reason: expect.any(InvalidTaskStateError),
    });
    const count = (await dataSource.query(
      "SELECT count(*)::int AS count FROM task_runs WHERE task_id = $1",
      [task.id],
    )) as Array<{ count: number }>;
    expect(count).toEqual([{ count: 1 }]);
  });
});
