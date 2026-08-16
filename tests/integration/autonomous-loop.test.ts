import { randomUUID } from "node:crypto";

import type { AgentContextSection, AgentRuntime } from "@1122/agent-runtime";
import {
  AutonomousTaskProcessor,
  JsonAutonomousOutputValidator,
} from "@1122/autonomy";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus } from "@1122/events";
import {
  PostgresTaskPlanningRepository,
  PostgresTaskRepository,
  TaskPlanningService,
  TaskService,
} from "@1122/task-core";
import {
  BullTaskQueue,
  BullTaskWorker,
  loadTaskQueueConfig,
} from "@1122/task-queue";
import { PostgresWorkerRepository, WorkerService } from "@1122/worker-core";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";
import { startTestRedis, stopTestRedis } from "../support/redis.js";

describe("queue-driven autonomous worker cycle", () => {
  let source: DataSource;
  let postgresName: string | undefined;
  let redisName: string | undefined;
  let redisUrl = "";
  let workerId = "";
  let tasks: TaskService;
  let workers: WorkerService;
  let planning: TaskPlanningService;

  beforeAll(async () => {
    const [postgres, redis] = await Promise.all([
      startTestPostgres(),
      startTestRedis(),
    ]);
    postgresName = postgres.containerName;
    redisName = redis.containerName;
    redisUrl = redis.connectionString;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 8,
    } satisfies DatabaseConfig);
    await migrateDatabase(source);
    const seed = await seedSystemData(source);
    const rows = (await source.query(
      `INSERT INTO workers(slug,name,role,domain_id,runtime_profile_id,status)
       VALUES('autonomous-mounir','Mounir','Digital Marketing Agent',$1,
              'test-runtime','idle') RETURNING id`,
      [seed.digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    workerId = rows[0]?.id ?? "";
    const bus = new InMemoryEventBus();
    tasks = new TaskService(new PostgresTaskRepository(source), bus);
    planning = new TaskPlanningService(
      new PostgresTaskPlanningRepository(source),
      bus,
    );
    workers = new WorkerService(new PostgresWorkerRepository(source), bus);
  }, 120_000);

  afterAll(async () => {
    if (source?.isInitialized) await source.destroy();
    await Promise.all([
      stopTestPostgres(postgresName),
      stopTestRedis(redisName),
    ]);
  });

  it("observes, plans, executes, validates, reports, and returns idle", async () => {
    const task = await tasks.queue({
      workerId,
      title: "Prepare campaign",
      objective:
        "Research current sources, evaluate opportunities, prepare a draft, validate evidence, and deliver a campaign report",
      input: { target: 3 },
      priority: 80,
    });
    const calls: string[] = [];
    const runtime: AgentRuntime = {
      descriptor: {
        provider: "deterministic-test",
        version: "1.0.0",
        capabilities: ["tools"],
      },
      async startTask(request) {
        calls.push(`start:${request.task.title}`);
        return {
          id: "agent-thread-1",
          provider: "deterministic-test",
          taskId: request.task.taskId,
          workerId: request.task.workerId,
          status: "completed",
          output: { sources: 3 },
          startedAt: new Date(),
          finishedAt: new Date(),
        };
      },
      async continueTask(request) {
        calls.push("continue");
        return {
          id: request.runId,
          provider: "deterministic-test",
          taskId: request.taskId,
          workerId: request.workerId,
          status: "completed",
          output: { report: "1122 campaign ready", sources: 3 },
          startedAt: new Date(),
          finishedAt: new Date(),
        };
      },
      async cancel() {},
    };
    const processor = new AutonomousTaskProcessor(
      tasks,
      planning,
      workers,
      { resolve: () => runtime },
      {
        load: async (): Promise<readonly AgentContextSection[]> => [
          { name: "WORKER", content: { name: "Mounir" } },
          { name: "DOMAIN", content: { name: "Digital Marketing" } },
          { name: "SKILLS", content: [] },
          { name: "MEMORY", content: [] },
          { name: "TOOLS", content: [] },
          { name: "CONSTRAINTS", content: [] },
          { name: "OUTPUT_CONTRACT", content: { type: "object" } },
        ],
      },
      { requiresPlan: () => true },
      {
        plan: async () => ({
          summary: "Research then deliver",
          steps: [
            { title: "Research", objective: "Collect verified sources" },
            { title: "Deliver", objective: "Create the campaign report" },
          ],
        }),
      },
      new JsonAutonomousOutputValidator(),
    );
    const queueConfig = loadTaskQueueConfig({
      TASK_QUEUE_REDIS_URL: redisUrl,
      TASK_QUEUE_NAME: `autonomy-${randomUUID().slice(0, 8)}`,
      TASK_QUEUE_PREFIX: `test-${randomUUID().slice(0, 8)}`,
      TASK_QUEUE_CONCURRENCY: "1",
      TASK_QUEUE_ATTEMPTS: "2",
      TASK_QUEUE_BACKOFF_MS: "50",
      TASK_QUEUE_TIMEOUT_MS: "10000",
      TASK_QUEUE_LOCK_MS: "3000",
      TASK_QUEUE_STALLED_INTERVAL_MS: "1000",
      TASK_QUEUE_MAX_STALLED: "1",
      TASK_QUEUE_CANCELLATION_POLL_MS: "25",
    });
    const queue = new BullTaskQueue(queueConfig);
    const queueWorker = new BullTaskWorker(queueConfig, processor.handle);
    try {
      await Promise.all([queue.waitUntilReady(), queueWorker.waitUntilReady()]);
      queueWorker.start();
      await queue.enqueue({
        taskId: task.id,
        workerId,
        priority: task.priority,
      });
      await queue.waitUntilFinished(task.id, 20_000);
      await expect(tasks.get(task.id)).resolves.toMatchObject({
        status: "completed",
      });
      await expect(workers.get(workerId)).resolves.toMatchObject({
        status: "idle",
      });
      const runs = (await source.query(
        `SELECT id,output FROM task_runs WHERE task_id=$1`,
        [task.id],
      )) as Array<{ id: string; output: unknown }>;
      expect(runs[0]?.output).toEqual({
        report: "1122 campaign ready",
        sources: 3,
      });
      const plan = await planning.get(task.id, runs[0]?.id ?? "");
      expect(plan).toMatchObject({ status: "completed", progress: 100 });
      expect(calls).toEqual(["start:Research", "continue"]);
      const events = (await source.query(
        `SELECT type FROM worker_events WHERE task_id=$1 ORDER BY sequence`,
        [task.id],
      )) as Array<{ type: string }>;
      expect(events.map(({ type }) => type)).toEqual([
        "task.created",
        "task.claimed",
        "task.started",
        "task.plan.created",
        "task.progress",
        "task.progress",
        "task.progress",
        "task.progress",
        "task.completed",
      ]);
    } finally {
      await queueWorker.close();
      await queue.close();
    }
  }, 60_000);
});
