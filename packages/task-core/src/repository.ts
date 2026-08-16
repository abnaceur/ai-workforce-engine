import {
  createDomainEvent,
  type AnyTaskEvent,
  type EventDataMap,
  type TaskLifecycleEventType,
} from "@1122/events";
import type {
  ClaimTaskInput,
  CreateTaskInput,
  FailTaskInput,
  JsonValue,
  Task,
  TaskRun,
  TaskRunError,
  TaskRunStatus,
  TaskStatus,
} from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";

import {
  DuplicateTaskIdempotencyError,
  InvalidTaskPlanStateError,
  InvalidTaskStateError,
  TaskApprovalPendingError,
  TaskNotFoundError,
  TaskReferenceError,
  TaskRunNotFoundError,
  TaskValidationError,
} from "./errors.js";
import {
  transitionTaskRunState,
  transitionTaskState,
  type TaskAction,
  type TaskRunAction,
} from "./state-machine.js";
import {
  normalizeCreateTaskInput,
  validateClaimTaskInput,
  validateFailTaskInput,
  validateOutput,
  validateTaskId,
  validateWaitReason,
} from "./validation.js";

interface TaskRow {
  readonly id: string;
  readonly worker_id: string;
  readonly parent_task_id: string | null;
  readonly title: string;
  readonly objective: string;
  readonly input: JsonValue | null;
  readonly priority: number;
  readonly status: TaskStatus;
  readonly idempotency_key: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly completed_at: Date | null;
}

interface TaskRunRow {
  readonly id: string;
  readonly task_id: string;
  readonly attempt: number;
  readonly status: TaskRunStatus;
  readonly runtime_provider: string;
  readonly runtime_profile_version: string;
  readonly context_snapshot: Record<string, JsonValue>;
  readonly output: JsonValue | null;
  readonly error: TaskRunError | null;
  readonly started_at: Date | null;
  readonly finished_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface TaskMutationResult {
  readonly task: Task;
  readonly event: AnyTaskEvent;
}

export interface TaskRunMutationResult extends TaskMutationResult {
  readonly run: TaskRun;
}

export interface TaskCancelResult extends TaskMutationResult {
  readonly run?: TaskRun;
}

export interface TaskRepository {
  queue(input: CreateTaskInput): Promise<TaskMutationResult>;
  findById(id: string): Promise<Task | undefined>;
  findByIdempotency(
    workerId: string,
    idempotencyKey: string,
  ): Promise<Task | undefined>;
  list(workerId: string): Promise<readonly Task[]>;
  claim(id: string, input: ClaimTaskInput): Promise<TaskRunMutationResult>;
  start(id: string, runId: string): Promise<TaskRunMutationResult>;
  wait(
    id: string,
    runId: string,
    reason: string,
  ): Promise<TaskRunMutationResult>;
  resume(id: string, runId: string): Promise<TaskRunMutationResult>;
  complete(
    id: string,
    runId: string,
    output?: JsonValue,
  ): Promise<TaskRunMutationResult>;
  fail(
    id: string,
    runId: string,
    input: FailTaskInput,
  ): Promise<TaskRunMutationResult>;
  cancel(id: string): Promise<TaskCancelResult>;
  retry(id: string): Promise<TaskMutationResult>;
}

const RETURNING_TASK = `
  id, worker_id, parent_task_id, title, objective, input, priority, status,
  idempotency_key, created_at, updated_at, completed_at
`;
const RETURNING_RUN = `
  id, task_id, attempt, status, runtime_provider, runtime_profile_version,
  context_snapshot, output, error, started_at, finished_at, created_at, updated_at
`;

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Task mutation returned invalid data");
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

function toTask(row: TaskRow): Task {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    ...(row.parent_task_id === null
      ? {}
      : { parentTaskId: row.parent_task_id }),
    title: row.title,
    objective: row.objective,
    ...(row.input === null ? {} : { input: row.input }),
    priority: row.priority,
    status: row.status,
    ...(row.idempotency_key === null
      ? {}
      : { idempotencyKey: row.idempotency_key }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.completed_at === null ? {} : { completedAt: row.completed_at }),
  });
}

function toRun(row: TaskRunRow): TaskRun {
  return Object.freeze({
    id: row.id,
    taskId: row.task_id,
    attempt: row.attempt,
    status: row.status,
    runtimeProvider: row.runtime_provider,
    runtimeProfileVersion: row.runtime_profile_version,
    contextSnapshot: Object.freeze({ ...row.context_snapshot }),
    ...(row.output === null ? {} : { output: row.output }),
    ...(row.error === null ? {} : { error: Object.freeze({ ...row.error }) }),
    ...(row.started_at === null ? {} : { startedAt: row.started_at }),
    ...(row.finished_at === null ? {} : { finishedAt: row.finished_at }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function databaseDetails(error: unknown): {
  readonly code?: string;
  readonly constraint?: string;
} {
  if (typeof error !== "object" || error === null) return {};
  const candidate = error as {
    readonly code?: string;
    readonly constraint?: string;
    readonly driverError?: {
      readonly code?: string;
      readonly constraint?: string;
    };
  };
  return {
    code: candidate.driverError?.code ?? candidate.code,
    constraint: candidate.driverError?.constraint ?? candidate.constraint,
  };
}

async function taskEvent<Type extends TaskLifecycleEventType>(
  manager: EntityManager,
  task: Task,
  type: Type,
  data: EventDataMap[Type],
): Promise<AnyTaskEvent> {
  const rows = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, sequence, occurred_at`,
    [
      task.workerId,
      task.id,
      type,
      JSON.stringify({ schemaVersion: 1, ...data }),
    ],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = rows[0];
  if (!row) throw new Error("Task event insert returned no data");
  const runId =
    "runId" in data && typeof data.runId === "string" ? data.runId : undefined;
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "task", id: task.id },
    correlation: {
      workerId: task.workerId,
      taskId: task.id,
      ...(runId ? { runId } : {}),
    },
    data,
  }) as AnyTaskEvent;
}

async function lockedTask(
  manager: EntityManager,
  id: string,
): Promise<TaskRow> {
  const rows = (await manager.query(
    `SELECT ${RETURNING_TASK} FROM tasks WHERE id = $1 FOR UPDATE`,
    [id],
  )) as TaskRow[];
  const row = rows[0];
  if (!row) throw new TaskNotFoundError();
  return row;
}

async function lockedRun(
  manager: EntityManager,
  taskId: string,
  runId: string,
): Promise<TaskRunRow> {
  const rows = (await manager.query(
    `SELECT ${RETURNING_RUN} FROM task_runs
     WHERE id = $1 AND task_id = $2 FOR UPDATE`,
    [runId, taskId],
  )) as TaskRunRow[];
  const row = rows[0];
  if (!row) throw new TaskRunNotFoundError();
  return row;
}

async function activeRun(
  manager: EntityManager,
  taskId: string,
): Promise<TaskRunRow> {
  const rows = (await manager.query(
    `SELECT ${RETURNING_RUN} FROM task_runs
     WHERE task_id = $1 AND status IN ('pending', 'running', 'waiting')
     ORDER BY attempt DESC LIMIT 1 FOR UPDATE`,
    [taskId],
  )) as TaskRunRow[];
  const row = rows[0];
  if (!row) throw new TaskRunNotFoundError();
  return row;
}

async function terminateActivePlan(
  manager: EntityManager,
  runId: string,
  status: "failed" | "cancelled",
): Promise<void> {
  const plans = (await manager.query(
    `SELECT id FROM task_plans WHERE run_id = $1 AND status = 'active' FOR UPDATE`,
    [runId],
  )) as Array<{ id: string }>;
  const plan = plans[0];
  if (!plan) return;
  await manager.query(
    `UPDATE task_plan_steps SET status = 'cancelled', finished_at = now()
     WHERE plan_id = $1 AND status IN ('pending', 'in_progress')`,
    [plan.id],
  );
  await manager.query(
    `UPDATE task_plans SET status = $2, completed_at = now() WHERE id = $1`,
    [plan.id, status],
  );
}

async function rejectPendingApproval(
  manager: EntityManager,
  runId: string,
): Promise<void> {
  const result = await manager.query(
    `UPDATE approval_requests SET status = 'rejected', resolved_at = now(),
       resolved_by = 'system:task-lifecycle',
       resolution_note = 'Task terminated before approval resolution'
     WHERE run_id = $1 AND status = 'approval_required'
     RETURNING id, worker_id, task_id, run_id`,
    [runId],
  );
  const approvals = extractRows<{
    readonly id: string;
    readonly worker_id: string;
    readonly task_id: string;
    readonly run_id: string;
  }>(result);
  for (const approval of approvals)
    await manager.query(
      `INSERT INTO worker_events (worker_id, task_id, type, payload)
       VALUES ($1, $2, 'approval.rejected', $3::jsonb)`,
      [
        approval.worker_id,
        approval.task_id,
        JSON.stringify({
          schemaVersion: 1,
          approvalId: approval.id,
          workerId: approval.worker_id,
          taskId: approval.task_id,
          runId: approval.run_id,
          operatorId: "system:task-lifecycle",
        }),
      ],
    );
}

async function changeTask(
  manager: EntityManager,
  row: TaskRow,
  action: TaskAction,
): Promise<Task> {
  const status = transitionTaskState(row.status, action);
  const finished = ["completed", "failed", "cancelled"].includes(status);
  const rows = extractRows<TaskRow>(
    await manager.query(
      `UPDATE tasks SET status = $2,
         completed_at = CASE WHEN $3 THEN now() ELSE NULL END
       WHERE id = $1 RETURNING ${RETURNING_TASK}`,
      [row.id, status, finished],
    ),
  );
  const updated = rows[0];
  if (!updated) throw new TaskNotFoundError();
  return toTask(updated);
}

async function changeRun(
  manager: EntityManager,
  row: TaskRunRow,
  action: TaskRunAction,
  values: { readonly output?: JsonValue; readonly error?: TaskRunError } = {},
): Promise<TaskRun> {
  const status = transitionTaskRunState(row.status, action);
  const started = action === "start";
  const finished = ["completed", "failed", "cancelled"].includes(status);
  const rows = extractRows<TaskRunRow>(
    await manager.query(
      `UPDATE task_runs SET
         status = $2,
         output = $3::jsonb,
         error = $4::jsonb,
         started_at = CASE WHEN $5 THEN COALESCE(started_at, now()) ELSE started_at END,
         finished_at = CASE WHEN $6 THEN now() ELSE NULL END
       WHERE id = $1 RETURNING ${RETURNING_RUN}`,
      [
        row.id,
        status,
        values.output === undefined ? null : JSON.stringify(values.output),
        values.error === undefined ? null : JSON.stringify(values.error),
        started,
        finished,
      ],
    ),
  );
  const updated = rows[0];
  if (!updated) throw new TaskRunNotFoundError();
  return toRun(updated);
}

export class PostgresTaskRepository implements TaskRepository {
  constructor(private readonly dataSource: DataSource) {}

  async queue(input: CreateTaskInput): Promise<TaskMutationResult> {
    const normalized = normalizeCreateTaskInput(input);
    try {
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          const workers = (await manager.query(
            `SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL FOR SHARE`,
            [normalized.workerId],
          )) as Array<{ id: string }>;
          if (!workers[0]) throw new TaskReferenceError();
          if (normalized.parentTaskId) {
            const parents = (await manager.query(
              `SELECT id FROM tasks WHERE id = $1 AND worker_id = $2 FOR SHARE`,
              [normalized.parentTaskId, normalized.workerId],
            )) as Array<{ id: string }>;
            if (!parents[0]) throw new TaskReferenceError();
          }
          const rows = (await manager.query(
            `INSERT INTO tasks (
             worker_id, parent_task_id, title, objective, input, priority,
             idempotency_key
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
           RETURNING ${RETURNING_TASK}`,
            [
              normalized.workerId,
              normalized.parentTaskId ?? null,
              normalized.title,
              normalized.objective,
              normalized.input === undefined
                ? null
                : JSON.stringify(normalized.input),
              normalized.priority,
              normalized.idempotencyKey ?? null,
            ],
          )) as TaskRow[];
          const row = rows[0];
          if (!row) throw new Error("Task insert returned no data");
          const task = toTask(row);
          const event = await taskEvent(manager, task, "task.created", {
            taskId: task.id,
            workerId: task.workerId,
          });
          return Object.freeze({ task, event });
        },
      );
    } catch (error) {
      const details = databaseDetails(error);
      if (
        details.code === "23505" &&
        details.constraint === "tasks_worker_idempotency_key_uq"
      )
        throw new DuplicateTaskIdempotencyError();
      if (details.code === "23503") throw new TaskReferenceError();
      throw error;
    }
  }

  async findById(id: string): Promise<Task | undefined> {
    validateTaskId(id);
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_TASK} FROM tasks WHERE id = $1`,
      [id],
    )) as TaskRow[];
    return rows[0] ? toTask(rows[0]) : undefined;
  }

  async findByIdempotency(
    workerId: string,
    idempotencyKey: string,
  ): Promise<Task | undefined> {
    validateTaskId(workerId);
    const normalized = idempotencyKey.trim();
    if (!normalized || normalized.length > 200)
      throw new TaskValidationError("Task idempotency key is invalid");
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_TASK} FROM tasks
       WHERE worker_id = $1 AND idempotency_key = $2`,
      [workerId, normalized],
    )) as TaskRow[];
    return rows[0] ? toTask(rows[0]) : undefined;
  }

  async list(workerId: string): Promise<readonly Task[]> {
    validateTaskId(workerId);
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_TASK} FROM tasks
       WHERE worker_id = $1 ORDER BY priority DESC, created_at ASC, id ASC`,
      [workerId],
    )) as TaskRow[];
    return Object.freeze(rows.map(toTask));
  }

  async claim(
    id: string,
    input: ClaimTaskInput,
  ): Promise<TaskRunMutationResult> {
    validateTaskId(id);
    validateClaimTaskInput(input);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, "claim");
      const attempts = (await manager.query(
        `SELECT COALESCE(MAX(attempt), 0)::int AS attempt
         FROM task_runs WHERE task_id = $1`,
        [id],
      )) as Array<{ attempt: number }>;
      const attempt = (attempts[0]?.attempt ?? 0) + 1;
      const runRows = (await manager.query(
        `INSERT INTO task_runs (
           task_id, attempt, runtime_provider, runtime_profile_version,
           context_snapshot
         ) VALUES ($1, $2, $3, $4, $5::jsonb)
         RETURNING ${RETURNING_RUN}`,
        [
          id,
          attempt,
          input.runtimeProvider,
          input.runtimeProfileVersion,
          JSON.stringify(input.contextSnapshot ?? {}),
        ],
      )) as TaskRunRow[];
      const runRow = runRows[0];
      if (!runRow) throw new Error("Task run insert returned no data");
      const task = await changeTask(manager, row, "claim");
      const run = toRun(runRow);
      const event = await taskEvent(manager, task, "task.claimed", {
        taskId: task.id,
        workerId: task.workerId,
        runId: run.id,
        attempt: run.attempt,
      });
      return Object.freeze({ task, run, event });
    });
  }

  async start(id: string, runId: string): Promise<TaskRunMutationResult> {
    validateTaskId(id);
    validateTaskId(runId);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      if (row.status !== "running")
        throw new InvalidTaskStateError("run", row.status);
      const task = toTask(row);
      const run = await changeRun(
        manager,
        await lockedRun(manager, id, runId),
        "start",
      );
      const event = await taskEvent(manager, task, "task.started", {
        taskId: task.id,
        workerId: task.workerId,
        runId: run.id,
      });
      return Object.freeze({ task, run, event });
    });
  }

  async wait(
    id: string,
    runId: string,
    rawReason: string,
  ): Promise<TaskRunMutationResult> {
    validateTaskId(id);
    validateTaskId(runId);
    const reason = validateWaitReason(rawReason);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, "wait");
      const runRow = await lockedRun(manager, id, runId);
      transitionTaskRunState(runRow.status, "wait");
      const task = await changeTask(manager, row, "wait");
      const run = await changeRun(manager, runRow, "wait");
      const event = await taskEvent(manager, task, "task.waiting", {
        taskId: task.id,
        workerId: task.workerId,
        runId: run.id,
        reason,
      });
      return Object.freeze({ task, run, event });
    });
  }

  async resume(id: string, runId: string): Promise<TaskRunMutationResult> {
    return this.transitionRun(id, runId, "resume", "task.resumed");
  }

  async complete(
    id: string,
    runId: string,
    output?: JsonValue,
  ): Promise<TaskRunMutationResult> {
    validateOutput(output);
    return this.transitionRun(id, runId, "complete", "task.completed", {
      ...(output === undefined ? {} : { output }),
    });
  }

  async fail(
    id: string,
    runId: string,
    input: FailTaskInput,
  ): Promise<TaskRunMutationResult> {
    validateFailTaskInput(input);
    validateTaskId(id);
    validateTaskId(runId);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, "fail");
      const runRow = await lockedRun(manager, id, runId);
      transitionTaskRunState(runRow.status, "fail");
      const task = await changeTask(manager, row, "fail");
      const run = await changeRun(manager, runRow, "fail", {
        error: input.error,
      });
      await terminateActivePlan(manager, run.id, "failed");
      await rejectPendingApproval(manager, run.id);
      const event = await taskEvent(manager, task, "task.failed", {
        taskId: task.id,
        workerId: task.workerId,
        runId: run.id,
        errorCode: input.error.code,
      });
      return Object.freeze({ task, run, event });
    });
  }

  async cancel(id: string): Promise<TaskCancelResult> {
    validateTaskId(id);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, "cancel");
      const run =
        row.status === "queued"
          ? undefined
          : await changeRun(manager, await activeRun(manager, id), "cancel");
      if (run) {
        await terminateActivePlan(manager, run.id, "cancelled");
        await rejectPendingApproval(manager, run.id);
      }
      const task = await changeTask(manager, row, "cancel");
      const event = await taskEvent(manager, task, "task.cancelled", {
        taskId: task.id,
        workerId: task.workerId,
        ...(run ? { runId: run.id } : {}),
      });
      return Object.freeze({ task, ...(run ? { run } : {}), event });
    });
  }

  async retry(id: string): Promise<TaskMutationResult> {
    validateTaskId(id);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, "retry");
      const attempts = (await manager.query(
        `SELECT COALESCE(MAX(attempt), 0)::int AS attempt
         FROM task_runs WHERE task_id = $1`,
        [id],
      )) as Array<{ attempt: number }>;
      const task = await changeTask(manager, row, "retry");
      const event = await taskEvent(manager, task, "task.retried", {
        taskId: task.id,
        workerId: task.workerId,
        previousAttempt: attempts[0]?.attempt ?? 0,
      });
      return Object.freeze({ task, event });
    });
  }

  private async transitionRun<Type extends "task.resumed" | "task.completed">(
    id: string,
    runId: string,
    action: Extract<TaskAction, "resume" | "complete">,
    eventType: Type,
    values: { readonly output?: JsonValue } = {},
  ): Promise<TaskRunMutationResult> {
    validateTaskId(id);
    validateTaskId(runId);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const row = await lockedTask(manager, id);
      transitionTaskState(row.status, action);
      const runRow = await lockedRun(manager, id, runId);
      transitionTaskRunState(runRow.status, action);
      if (action === "resume") {
        const approvals = (await manager.query(
          `SELECT id FROM approval_requests
           WHERE run_id = $1 AND status = 'approval_required' FOR UPDATE`,
          [runId],
        )) as Array<{ id: string }>;
        if (approvals[0]) throw new TaskApprovalPendingError();
      }
      if (action === "complete") {
        const plans = (await manager.query(
          `SELECT status FROM task_plans WHERE run_id = $1 FOR UPDATE`,
          [runId],
        )) as Array<{
          status: "active" | "completed" | "failed" | "cancelled";
        }>;
        const plan = plans[0];
        if (plan && plan.status !== "completed")
          throw new InvalidTaskPlanStateError(
            "complete a task with",
            plan.status,
          );
      }
      const task = await changeTask(manager, row, action);
      const run = await changeRun(manager, runRow, action, values);
      const event = await taskEvent(manager, task, eventType, {
        taskId: task.id,
        workerId: task.workerId,
        runId: run.id,
      } as EventDataMap[Type]);
      return Object.freeze({ task, run, event });
    });
  }
}
