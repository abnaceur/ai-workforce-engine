import type { JsonValue } from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";

import type {
  CreateWorkerScheduleInput,
  ScheduleClaim,
  UpdateWorkerScheduleInput,
  WorkerSchedule,
} from "./contracts.js";
import { nextCronRun } from "./cron.js";
import { SchedulingError } from "./errors.js";
import {
  normalizeCreateSchedule,
  validateScheduleId,
  validateUpdateSchedule,
} from "./validation.js";

interface ScheduleRow {
  readonly id: string;
  readonly worker_id: string;
  readonly name: string;
  readonly cron_expression: string;
  readonly timezone: string;
  readonly enabled: boolean;
  readonly task_title: string;
  readonly task_objective: string;
  readonly task_input: JsonValue | null;
  readonly priority: number;
  readonly next_run_at: Date | null;
  readonly last_run_at: Date | null;
  readonly last_task_id: string | null;
  readonly last_status: "task_created" | "failed" | null;
  readonly failure: string | null;
  readonly version: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface RunRow {
  readonly id: string;
  readonly scheduled_for: Date;
  readonly lease_until: Date;
}

interface ExpiredRunRow extends ScheduleRow {
  readonly run_id: string;
  readonly scheduled_for: Date;
}

const COLUMNS = `id,worker_id,name,cron_expression,timezone,enabled,
  task_title,task_objective,task_input,priority,next_run_at,last_run_at,
  last_task_id,last_status,failure,version,created_at,updated_at`;
const SCHEDULE_COLUMNS = `s.id,s.worker_id,s.name,s.cron_expression,s.timezone,
  s.enabled,s.task_title,s.task_objective,s.task_input,s.priority,s.next_run_at,
  s.last_run_at,s.last_task_id,s.last_status,s.failure,s.version,s.created_at,
  s.updated_at`;

function mutationRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Schedule mutation returned invalid data");
  return (
    Array.isArray(result[0]) && typeof result[1] === "number"
      ? result[0]
      : result
  ) as Row[];
}

function schedule(row: ScheduleRow): WorkerSchedule {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    name: row.name,
    cronExpression: row.cron_expression,
    timezone: row.timezone,
    enabled: row.enabled,
    taskTitle: row.task_title,
    taskObjective: row.task_objective,
    ...(row.task_input === null ? {} : { taskInput: row.task_input }),
    priority: row.priority,
    ...(row.next_run_at === null ? {} : { nextRunAt: row.next_run_at }),
    ...(row.last_run_at === null ? {} : { lastRunAt: row.last_run_at }),
    ...(row.last_task_id === null ? {} : { lastTaskId: row.last_task_id }),
    ...(row.last_status === null ? {} : { lastStatus: row.last_status }),
    ...(row.failure === null ? {} : { failure: row.failure }),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function locked(
  manager: EntityManager,
  id: string,
): Promise<ScheduleRow> {
  const rows = (await manager.query(
    `SELECT ${COLUMNS} FROM worker_schedules
     WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
    [id],
  )) as ScheduleRow[];
  const row = rows[0];
  if (!row)
    throw new SchedulingError("SCHEDULE_NOT_FOUND", "Schedule was not found");
  return row;
}

function databaseCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as {
    readonly code?: string;
    readonly driverError?: { readonly code?: string };
  };
  return value.driverError?.code ?? value.code;
}

function translateDatabaseError(error: unknown): never {
  const code = databaseCode(error);
  if (code === "23505")
    throw new SchedulingError(
      "SCHEDULE_CONFLICT",
      "A schedule with this name already exists for the worker",
    );
  if (code === "23503")
    throw new SchedulingError(
      "SCHEDULE_INVALID",
      "Schedule references an unavailable worker",
    );
  throw error;
}

export class PostgresScheduleRepository {
  constructor(private readonly source: DataSource) {}

  async create(
    input: CreateWorkerScheduleInput,
    now = new Date(),
  ): Promise<WorkerSchedule> {
    const value = normalizeCreateSchedule(input, now);
    try {
      const rows = mutationRows<ScheduleRow>(
        await this.source.query(
          `INSERT INTO worker_schedules
             (worker_id,name,cron_expression,timezone,enabled,task_title,
              task_objective,task_input,priority,next_run_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
           RETURNING ${COLUMNS}`,
          [
            value.workerId,
            value.name,
            value.cronExpression,
            value.timezone,
            value.enabled,
            value.taskTitle,
            value.taskObjective,
            value.taskInput === undefined
              ? null
              : JSON.stringify(value.taskInput),
            value.priority,
            value.nextRunAt ?? null,
          ],
        ),
      );
      const row = rows[0];
      if (!row) throw new Error("Schedule insert returned no row");
      return schedule(row);
    } catch (error) {
      translateDatabaseError(error);
    }
  }

  async get(id: string): Promise<WorkerSchedule | undefined> {
    validateScheduleId(id);
    const rows = (await this.source.query(
      `SELECT ${COLUMNS} FROM worker_schedules
       WHERE id=$1 AND deleted_at IS NULL`,
      [id],
    )) as ScheduleRow[];
    return rows[0] ? schedule(rows[0]) : undefined;
  }

  async list(workerId: string): Promise<readonly WorkerSchedule[]> {
    validateScheduleId(workerId);
    const rows = (await this.source.query(
      `SELECT ${COLUMNS} FROM worker_schedules
       WHERE worker_id=$1 AND deleted_at IS NULL ORDER BY name,id`,
      [workerId],
    )) as ScheduleRow[];
    return Object.freeze(rows.map(schedule));
  }

  async update(
    id: string,
    input: UpdateWorkerScheduleInput,
    now = new Date(),
  ): Promise<WorkerSchedule> {
    validateScheduleId(id);
    validateUpdateSchedule(input);
    try {
      return await this.source.transaction(
        "READ COMMITTED",
        async (manager) => {
          const current = await locked(manager, id);
          if (current.version !== input.expectedVersion)
            throw new SchedulingError(
              "SCHEDULE_CONFLICT",
              "Schedule version changed",
            );
          const cron =
            input.cronExpression?.trim().replace(/\s+/g, " ") ??
            current.cron_expression;
          const timezone = input.timezone?.trim() ?? current.timezone;
          const next = current.enabled
            ? nextCronRun(cron, timezone, now)
            : null;
          const rows = mutationRows<ScheduleRow>(
            await manager.query(
              `UPDATE worker_schedules SET name=$2,cron_expression=$3,timezone=$4,
               task_title=$5,task_objective=$6,task_input=$7::jsonb,priority=$8,
               next_run_at=$9,version=version+1
             WHERE id=$1 RETURNING ${COLUMNS}`,
              [
                id,
                input.name?.trim() ?? current.name,
                cron,
                timezone,
                input.taskTitle?.trim() ?? current.task_title,
                input.taskObjective?.trim() ?? current.task_objective,
                input.taskInput === undefined
                  ? current.task_input === null
                    ? null
                    : JSON.stringify(current.task_input)
                  : JSON.stringify(input.taskInput),
                input.priority ?? current.priority,
                next,
              ],
            ),
          );
          const row = rows[0];
          if (!row) throw new Error("Schedule update returned no row");
          return schedule(row);
        },
      );
    } catch (error) {
      if (error instanceof SchedulingError) throw error;
      translateDatabaseError(error);
    }
  }

  async setEnabled(
    id: string,
    enabled: boolean,
    now = new Date(),
  ): Promise<WorkerSchedule> {
    validateScheduleId(id);
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const current = await locked(manager, id);
      const next = enabled
        ? nextCronRun(current.cron_expression, current.timezone, now)
        : null;
      const rows = mutationRows<ScheduleRow>(
        await manager.query(
          `UPDATE worker_schedules SET enabled=$2,next_run_at=$3,
             failure=NULL,version=version+1 WHERE id=$1 RETURNING ${COLUMNS}`,
          [id, enabled, next],
        ),
      );
      const row = rows[0];
      if (!row) throw new Error("Schedule state update returned no row");
      return schedule(row);
    });
  }

  async delete(id: string): Promise<void> {
    validateScheduleId(id);
    const rows = mutationRows<{ id: string }>(
      await this.source.query(
        `UPDATE worker_schedules SET deleted_at=now(),enabled=false,
           next_run_at=NULL,version=version+1
         WHERE id=$1 AND deleted_at IS NULL RETURNING id`,
        [id],
      ),
    );
    if (!rows[0])
      throw new SchedulingError("SCHEDULE_NOT_FOUND", "Schedule was not found");
  }

  async claimDue(
    now = new Date(),
    limit = 100,
    leaseMs = 300_000,
  ): Promise<readonly ScheduleClaim[]> {
    if (
      !Number.isFinite(now.getTime()) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1_000 ||
      !Number.isInteger(leaseMs) ||
      leaseMs < 10_000 ||
      leaseMs > 3_600_000
    )
      throw new SchedulingError(
        "SCHEDULE_INVALID",
        "Claim settings are invalid",
      );
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const leaseUntil = new Date(now.getTime() + leaseMs);
      const claims: ScheduleClaim[] = [];
      const expired = (await manager.query(
        `SELECT r.id AS run_id,r.scheduled_for,${SCHEDULE_COLUMNS}
         FROM schedule_runs r JOIN worker_schedules s ON s.id=r.schedule_id
         WHERE r.status='running' AND r.lease_until<=$1
           AND s.enabled=true AND s.deleted_at IS NULL
         ORDER BY r.scheduled_for,r.id LIMIT $2 FOR UPDATE OF r SKIP LOCKED`,
        [now, limit],
      )) as ExpiredRunRow[];
      for (const row of expired) {
        await manager.query(
          `UPDATE schedule_runs SET lease_until=$2,attempt=attempt+1 WHERE id=$1`,
          [row.run_id, leaseUntil],
        );
        claims.push(
          Object.freeze({
            runId: row.run_id,
            schedule: schedule(row),
            scheduledFor: row.scheduled_for,
            leaseUntil,
          }),
        );
      }
      if (claims.length >= limit) return Object.freeze(claims);
      const due = (await manager.query(
        `SELECT ${COLUMNS} FROM worker_schedules
         WHERE enabled=true AND deleted_at IS NULL AND next_run_at<=$1
         ORDER BY next_run_at,id LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [now, limit - claims.length],
      )) as ScheduleRow[];
      for (const row of due) {
        const scheduledFor = row.next_run_at;
        if (!scheduledFor) continue;
        const runs = mutationRows<RunRow>(
          await manager.query(
            `INSERT INTO schedule_runs(schedule_id,scheduled_for,lease_until)
             VALUES($1,$2,$3) ON CONFLICT(schedule_id,scheduled_for) DO NOTHING
             RETURNING id,scheduled_for,lease_until`,
            [row.id, scheduledFor, leaseUntil],
          ),
        );
        await manager.query(
          `UPDATE worker_schedules SET next_run_at=$2 WHERE id=$1`,
          [row.id, nextCronRun(row.cron_expression, row.timezone, now)],
        );
        const run = runs[0];
        if (!run) continue;
        claims.push(
          Object.freeze({
            runId: run.id,
            schedule: schedule(row),
            scheduledFor,
            leaseUntil: run.lease_until,
          }),
        );
      }
      return Object.freeze(claims);
    });
  }

  async completeRun(
    runId: string,
    taskId: string,
    now = new Date(),
  ): Promise<void> {
    validateScheduleId(runId);
    validateScheduleId(taskId);
    await this.source.transaction("READ COMMITTED", async (manager) => {
      const rows = mutationRows<{ schedule_id: string; scheduled_for: Date }>(
        await manager.query(
          `UPDATE schedule_runs SET status='task_created',task_id=$2,
             completed_at=$3,lease_until=NULL
           WHERE id=$1 AND status='running'
           RETURNING schedule_id,scheduled_for`,
          [runId, taskId, now],
        ),
      );
      const row = rows[0];
      if (!row)
        throw new SchedulingError(
          "SCHEDULE_CONFLICT",
          "Schedule run is not active",
        );
      await manager.query(
        `UPDATE worker_schedules SET last_run_at=$2,last_task_id=$3,
           last_status='task_created',failure=NULL WHERE id=$1`,
        [row.schedule_id, row.scheduled_for, taskId],
      );
    });
  }

  async failRun(runId: string, error: string, now = new Date()): Promise<void> {
    validateScheduleId(runId);
    const safe =
      error.trim().slice(0, 2_000) || "Scheduled task creation failed";
    await this.source.transaction("READ COMMITTED", async (manager) => {
      const rows = mutationRows<{ schedule_id: string; scheduled_for: Date }>(
        await manager.query(
          `UPDATE schedule_runs SET status='failed',error=$2,completed_at=$3,
             lease_until=NULL WHERE id=$1 AND status='running'
           RETURNING schedule_id,scheduled_for`,
          [runId, safe, now],
        ),
      );
      const row = rows[0];
      if (!row)
        throw new SchedulingError(
          "SCHEDULE_CONFLICT",
          "Schedule run is not active",
        );
      await manager.query(
        `UPDATE worker_schedules SET last_run_at=$2,last_status='failed',
           failure=$3 WHERE id=$1`,
        [row.schedule_id, row.scheduled_for, safe],
      );
    });
  }
}
