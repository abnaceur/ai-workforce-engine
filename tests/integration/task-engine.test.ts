import { randomUUID } from "node:crypto";
import {
  DuplicateTaskIdempotencyError,
  DuplicateTaskPlanError,
  InvalidTaskStateError,
  InvalidTaskPlanStateError,
  InvalidTaskRunStateError,
  PostgresTaskPlanningRepository,
  PostgresTaskRepository,
  TaskPlanOrderError,
  TaskPlanNotFoundError,
  TaskPlanningService,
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
  let planning: TaskPlanningService;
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
    await dataSource.query("DELETE FROM task_plan_steps");
    await dataSource.query("DELETE FROM task_plans");
    await dataSource.query("DELETE FROM task_runs");
    await dataSource.query("DELETE FROM tasks");
    repository = new PostgresTaskRepository(dataSource);
    delivered = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      delivered.push(event);
    });
    service = new TaskService(repository, bus);
    planning = new TaskPlanningService(
      new PostgresTaskPlanningRepository(dataSource),
      bus,
    );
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

  it("persists an ordered execution plan, reports progress, and gates completion", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Produce campaign",
      objective: "Research, execute, validate, and deliver a campaign",
    });
    const claim = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    const planInput = {
      summary: "  Produce a sourced and validated campaign  ",
      steps: [
        { title: "Research", objective: "Collect relevant sources" },
        { title: "Plan", objective: "Create the campaign brief" },
        { title: "Execute", objective: "Draft campaign assets" },
        { title: "Validate", objective: "Validate and deliver output" },
      ],
    };
    await expect(
      planning.create(task.id, claim.run.id, planInput),
    ).rejects.toBeInstanceOf(InvalidTaskRunStateError);
    await service.run(task.id, claim.run.id);

    const unrelated = await service.queue({
      workerId: ownerId,
      title: "Unrelated task",
      objective: "Must not share a plan run",
    });
    const unrelatedClaim = await service.claim(unrelated.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await service.run(unrelated.id, unrelatedClaim.run.id);
    await expect(
      planning.create(task.id, unrelatedClaim.run.id, planInput),
    ).rejects.toBeInstanceOf(TaskPlanNotFoundError);

    let plan = await planning.create(task.id, claim.run.id, planInput);
    expect(plan).toMatchObject({
      taskId: task.id,
      runId: claim.run.id,
      summary: "Produce a sourced and validated campaign",
      status: "active",
      progress: 0,
    });
    expect(plan.steps.map(({ position, title, status }) => ({
      position,
      title,
      status,
    }))).toEqual([
      { position: 1, title: "Research", status: "pending" },
      { position: 2, title: "Plan", status: "pending" },
      { position: 3, title: "Execute", status: "pending" },
      { position: 4, title: "Validate", status: "pending" },
    ]);
    await expect(
      planning.create(task.id, claim.run.id, planInput),
    ).rejects.toBeInstanceOf(DuplicateTaskPlanError);
    await expect(
      planning.startStep(task.id, claim.run.id, plan.steps[1]?.id ?? ""),
    ).rejects.toBeInstanceOf(TaskPlanOrderError);
    await expect(
      service.complete(task.id, claim.run.id),
    ).rejects.toBeInstanceOf(InvalidTaskPlanStateError);

    for (const [index, step] of plan.steps.entries()) {
      plan = await planning.startStep(task.id, claim.run.id, step.id);
      expect(plan.steps[index]?.status).toBe("in_progress");
      plan = await planning.completeStep(task.id, claim.run.id, step.id, {
        output: { validated: true, step: index + 1 },
      });
      expect(plan.progress).toBe(Math.floor(((index + 1) * 100) / 4));
    }
    expect(plan).toMatchObject({ status: "completed", progress: 100 });
    expect(plan.completedAt).toBeInstanceOf(Date);
    await expect(planning.get(task.id, claim.run.id)).resolves.toEqual(plan);
    await expect(service.complete(task.id, claim.run.id, {
      campaign: "ready",
    })).resolves.toMatchObject({ task: { status: "completed" } });

    const events = delivered.filter(({ correlation }) =>
      correlation?.taskId === task.id,
    );
    expect(events.map(({ type }) => type)).toEqual([
      "task.created",
      "task.claimed",
      "task.started",
      "task.plan.created",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.progress",
      "task.completed",
    ]);
    expect(events.at(-2)).toMatchObject({
      type: "task.progress",
      data: { progress: 100, stepStatus: "completed" },
    });
  });

  it("preserves failed plans and creates a fresh plan for a retry run", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Recover planned work",
      objective: "Keep prior planning history after failure",
    });
    const first = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await service.run(task.id, first.run.id);
    let failedPlan = await planning.create(task.id, first.run.id, {
      summary: "First attempt",
      steps: [
        { title: "Research", objective: "Research" },
        { title: "Deliver", objective: "Deliver" },
      ],
    });
    failedPlan = await planning.startStep(
      task.id,
      first.run.id,
      failedPlan.steps[0]?.id ?? "",
    );
    failedPlan = await planning.failStep(
      task.id,
      first.run.id,
      failedPlan.steps[0]?.id ?? "",
      { error: { code: "SOURCE_UNAVAILABLE", category: "NETWORK", retryable: true } },
    );
    expect(failedPlan).toMatchObject({ status: "failed", progress: 0 });
    expect(failedPlan.steps.map(({ status }) => status)).toEqual([
      "failed",
      "cancelled",
    ]);
    await service.fail(task.id, first.run.id, {
      error: { code: "SOURCE_UNAVAILABLE", category: "NETWORK", retryable: true },
    });
    await service.retry(task.id);
    const second = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await service.run(task.id, second.run.id);
    const retryPlan = await planning.create(task.id, second.run.id, {
      summary: "Second attempt",
      steps: [
        { title: "Research", objective: "Use alternate source" },
        { title: "Deliver", objective: "Deliver" },
      ],
    });
    expect(retryPlan.id).not.toBe(failedPlan.id);
    await expect(planning.get(task.id, first.run.id)).resolves.toEqual(failedPlan);
    await expect(planning.get(task.id, second.run.id)).resolves.toEqual(retryPlan);

    await service.cancel(task.id);
    const cancelled = await planning.get(task.id, second.run.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.steps.map(({ status }) => status)).toEqual([
      "cancelled",
      "cancelled",
    ]);
  });

  it("serializes concurrent step starts so only one transition succeeds", async () => {
    const task = await service.queue({
      workerId: ownerId,
      title: "Concurrent plan",
      objective: "Serialize progress updates",
    });
    const claim = await service.claim(task.id, {
      runtimeProvider: "test",
      runtimeProfileVersion: "v1",
    });
    await service.run(task.id, claim.run.id);
    const plan = await planning.create(task.id, claim.run.id, {
      summary: "Ordered plan",
      steps: [
        { title: "First", objective: "Run first" },
        { title: "Second", objective: "Run second" },
      ],
    });
    const stepId = plan.steps[0]?.id ?? "";
    const starts = await Promise.allSettled([
      planning.startStep(task.id, claim.run.id, stepId),
      planning.startStep(task.id, claim.run.id, stepId),
    ]);
    expect(starts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(starts.filter(({ status }) => status === "rejected")).toHaveLength(1);
    const current = await planning.get(task.id, claim.run.id);
    expect(current.steps.map(({ status }) => status)).toEqual([
      "in_progress",
      "pending",
    ]);
  });
});
