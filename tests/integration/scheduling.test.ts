import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import { InMemoryEventBus } from "@1122/events";
import {
  PostgresScheduleRepository,
  SchedulingEngine,
  SchedulingError,
} from "@1122/scheduling";
import { PostgresTaskRepository, TaskService } from "@1122/task-core";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

describe("durable scheduling engine", () => {
  let source: DataSource;
  let containerName: string | undefined;
  let workerId = "";
  let schedules: PostgresScheduleRepository;
  let tasks: TaskService;
  let engine: SchedulingEngine;

  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 8,
    } satisfies DatabaseConfig);
    await migrateDatabase(source);
    const seed = await seedSystemData(source);
    const rows = (await source.query(
      `INSERT INTO workers(slug,name,role,domain_id,runtime_profile_id,status)
       VALUES('scheduled-mounir','Mounir','Digital Marketing Agent',$1,
              'codex-default','idle') RETURNING id`,
      [seed.digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    workerId = rows[0]?.id ?? "";
    schedules = new PostgresScheduleRepository(source);
    tasks = new TaskService(
      new PostgresTaskRepository(source),
      new InMemoryEventBus(),
    );
    engine = new SchedulingEngine(schedules, tasks);
  }, 120_000);

  afterAll(async () => {
    if (source?.isInitialized) await source.destroy();
    await stopTestPostgres(containerName);
  });

  it("creates a real task once, advances next run, and supports enable/disable", async () => {
    const created = await schedules.create(
      {
        workerId,
        name: "Daily opportunities",
        cronExpression: "0 9 * * *",
        timezone: "Asia/Dubai",
        taskTitle: "Research opportunities",
        taskObjective: "Find three evidence-backed opportunities for 1122",
        taskInput: { target: 3 },
        priority: 80,
      },
      new Date("2026-08-16T00:00:00.000Z"),
    );
    expect(created.nextRunAt?.toISOString()).toBe("2026-08-16T05:00:00.000Z");
    await expect(
      schedules.create(
        {
          workerId,
          name: "Daily opportunities",
          cronExpression: "0 9 * * *",
          timezone: "UTC",
          taskTitle: "Duplicate",
          taskObjective: "Must not be created",
        },
        new Date("2026-08-16T00:00:00.000Z"),
      ),
    ).rejects.toMatchObject({ code: "SCHEDULE_CONFLICT" });
    const results = await Promise.all([
      engine.tick(new Date("2026-08-16T05:00:00.000Z")),
      engine.tick(new Date("2026-08-16T05:00:00.000Z")),
    ]);
    expect(
      results.reduce((count, value) => count + value.created.length, 0),
    ).toBe(1);
    const queued = await tasks.list(workerId);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      title: "Research opportunities",
      input: {
        target: 3,
        schedule: {
          scheduleId: created.id,
          scheduledFor: "2026-08-16T05:00:00.000Z",
          timezone: "Asia/Dubai",
        },
      },
      status: "queued",
    });
    const recorded = await schedules.get(created.id);
    expect(recorded).toMatchObject({
      lastStatus: "task_created",
      lastTaskId: queued[0]?.id,
    });
    expect(recorded?.nextRunAt?.toISOString()).toBe("2026-08-17T05:00:00.000Z");
    expect(
      (await schedules.setEnabled(created.id, false)).nextRunAt,
    ).toBeUndefined();
    await expect(
      engine.tick(new Date("2026-08-18T05:00:00.000Z")),
    ).resolves.toMatchObject({ claimed: 0 });
    const enabled = await schedules.setEnabled(
      created.id,
      true,
      new Date("2026-08-18T00:00:00.000Z"),
    );
    expect(enabled.nextRunAt?.toISOString()).toBe("2026-08-18T05:00:00.000Z");
  });

  it("recovers an expired claim idempotently after task creation", async () => {
    const created = await schedules.create(
      {
        workerId,
        name: "Recovery schedule",
        cronExpression: "0 10 * * *",
        timezone: "UTC",
        taskTitle: "Recover task",
        taskObjective: "Prove restart-safe scheduling",
      },
      new Date("2026-08-16T00:00:00.000Z"),
    );
    const due = new Date("2026-08-16T10:00:00.000Z");
    const claims = await schedules.claimDue(due, 1, 10_000);
    const claim = claims[0];
    if (!claim) throw new Error("Schedule was not claimed");
    const key = `schedule:${created.id}:${due.toISOString()}`;
    const task = await tasks.queue({
      workerId,
      title: created.taskTitle,
      objective: created.taskObjective,
      idempotencyKey: key,
    });
    const recovered = await engine.tick(new Date(due.getTime() + 10_001));
    expect(recovered.created).toEqual([task]);
    expect((await schedules.get(created.id))?.lastTaskId).toBe(task.id);
  });

  it("records task creation failure and protects versioned updates", async () => {
    const created = await schedules.create(
      {
        workerId,
        name: "Failure schedule",
        cronExpression: "0 11 * * *",
        timezone: "UTC",
        taskTitle: "Will fail",
        taskObjective: "Record the failure",
      },
      new Date("2026-08-16T00:00:00.000Z"),
    );
    const updated = await schedules.update(
      created.id,
      { expectedVersion: created.version, priority: 90 },
      new Date("2026-08-16T00:00:00.000Z"),
    );
    await expect(
      schedules.update(created.id, {
        expectedVersion: created.version,
        name: "Stale",
      }),
    ).rejects.toBeInstanceOf(SchedulingError);
    await source.query(`UPDATE workers SET deleted_at=now() WHERE id=$1`, [
      workerId,
    ]);
    const result = await engine.tick(new Date("2026-08-16T11:00:00.000Z"));
    expect(result.failed).toHaveLength(1);
    expect(await schedules.get(updated.id)).toMatchObject({
      lastStatus: "failed",
      failure: "Task references are invalid",
    });
    await source.query(`UPDATE workers SET deleted_at=NULL WHERE id=$1`, [
      workerId,
    ]);
  });
});
