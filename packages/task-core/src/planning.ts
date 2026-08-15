import {
  createDomainEvent,
  type AnyTaskEvent,
  type EventBus,
  type EventDataMap,
} from "@1122/events";
import type {
  CompleteTaskPlanStepInput,
  CreateTaskPlanInput,
  FailTaskPlanStepInput,
  JsonValue,
  TaskPlan,
  TaskPlanStatus,
  TaskPlanStep,
  TaskPlanStepStatus,
  TaskRunError,
  TaskRunStatus,
  TaskStatus,
} from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";

import {
  DuplicateTaskPlanError,
  InvalidTaskPlanStateError,
  InvalidTaskRunStateError,
  InvalidTaskStateError,
  TaskPlanNotFoundError,
  TaskPlanOrderError,
  TaskPlanStepNotFoundError,
} from "./errors.js";
import {
  transitionTaskPlanState,
  transitionTaskPlanStepState,
} from "./planning-state-machine.js";
import {
  normalizeCreateTaskPlanInput,
  validateCompleteTaskPlanStepInput,
  validateFailTaskPlanStepInput,
  validateTaskId,
} from "./validation.js";

interface PlanRow {
  readonly id: string;
  readonly task_id: string;
  readonly run_id: string;
  readonly summary: string;
  readonly status: TaskPlanStatus;
  readonly progress: number;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly completed_at: Date | null;
}

interface StepRow {
  readonly id: string;
  readonly plan_id: string;
  readonly position: number;
  readonly title: string;
  readonly objective: string;
  readonly status: TaskPlanStepStatus;
  readonly output: JsonValue | null;
  readonly error: TaskRunError | null;
  readonly started_at: Date | null;
  readonly finished_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface PlanningContextRow {
  readonly worker_id: string;
  readonly task_status: TaskStatus;
  readonly run_status: TaskRunStatus;
}

export interface TaskPlanMutationResult {
  readonly plan: TaskPlan;
  readonly event: AnyTaskEvent;
}

export interface TaskPlanningRepository {
  create(
    taskId: string,
    runId: string,
    input: CreateTaskPlanInput,
  ): Promise<TaskPlanMutationResult>;
  findByRun(taskId: string, runId: string): Promise<TaskPlan | undefined>;
  startStep(
    taskId: string,
    runId: string,
    stepId: string,
  ): Promise<TaskPlanMutationResult>;
  completeStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: CompleteTaskPlanStepInput,
  ): Promise<TaskPlanMutationResult>;
  failStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: FailTaskPlanStepInput,
  ): Promise<TaskPlanMutationResult>;
}

const RETURNING_PLAN = `
  id, task_id, run_id, summary, status, progress, created_at, updated_at,
  completed_at
`;
const RETURNING_STEP = `
  id, plan_id, position, title, objective, status, output, error, started_at,
  finished_at, created_at, updated_at
`;

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result)) throw new Error("Task plan mutation returned invalid data");
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

function toStep(row: StepRow): TaskPlanStep {
  return Object.freeze({
    id: row.id,
    planId: row.plan_id,
    position: row.position,
    title: row.title,
    objective: row.objective,
    status: row.status,
    ...(row.output === null ? {} : { output: row.output }),
    ...(row.error === null ? {} : { error: Object.freeze({ ...row.error }) }),
    ...(row.started_at === null ? {} : { startedAt: row.started_at }),
    ...(row.finished_at === null ? {} : { finishedAt: row.finished_at }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toPlan(row: PlanRow, steps: readonly StepRow[]): TaskPlan {
  return Object.freeze({
    id: row.id,
    taskId: row.task_id,
    runId: row.run_id,
    summary: row.summary,
    status: row.status,
    progress: row.progress,
    steps: Object.freeze(steps.map(toStep)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.completed_at === null ? {} : { completedAt: row.completed_at }),
  });
}

function databaseConstraint(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as {
    readonly constraint?: string;
    readonly driverError?: { readonly constraint?: string };
  };
  return candidate.driverError?.constraint ?? candidate.constraint;
}

async function persistedEvent<Type extends "task.plan.created" | "task.progress">(
  manager: EntityManager,
  workerId: string,
  taskId: string,
  type: Type,
  data: EventDataMap[Type],
): Promise<AnyTaskEvent> {
  const rows = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, sequence, occurred_at`,
    [workerId, taskId, type, JSON.stringify({ schemaVersion: 1, ...data })],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = rows[0];
  if (!row) throw new Error("Task plan event insert returned no data");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "task", id: taskId },
    correlation: { workerId, taskId, runId: data.runId },
    data,
  }) as AnyTaskEvent;
}

async function loadPlan(
  manager: EntityManager | DataSource,
  taskId: string,
  runId: string,
  lock = false,
): Promise<{ readonly row: PlanRow; readonly steps: readonly StepRow[] } | undefined> {
  const rows = (await manager.query(
    `SELECT ${RETURNING_PLAN} FROM task_plans
     WHERE task_id = $1 AND run_id = $2${lock ? " FOR UPDATE" : ""}`,
    [taskId, runId],
  )) as PlanRow[];
  const row = rows[0];
  if (!row) return undefined;
  const steps = (await manager.query(
    `SELECT ${RETURNING_STEP} FROM task_plan_steps
     WHERE plan_id = $1 ORDER BY position`,
    [row.id],
  )) as StepRow[];
  return { row, steps };
}

async function requireLockedPlan(
  manager: EntityManager,
  taskId: string,
  runId: string,
): Promise<{ readonly row: PlanRow; readonly steps: readonly StepRow[] }> {
  const plan = await loadPlan(manager, taskId, runId, true);
  if (!plan) throw new TaskPlanNotFoundError();
  return plan;
}

function requireStep(
  steps: readonly StepRow[],
  stepId: string,
): StepRow {
  const step = steps.find(({ id }) => id === stepId);
  if (!step) throw new TaskPlanStepNotFoundError();
  return step;
}

export class PostgresTaskPlanningRepository implements TaskPlanningRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(
    taskId: string,
    runId: string,
    input: CreateTaskPlanInput,
  ): Promise<TaskPlanMutationResult> {
    validateTaskId(taskId);
    validateTaskId(runId);
    const normalized = normalizeCreateTaskPlanInput(input);
    try {
      return await this.dataSource.transaction("READ COMMITTED", async (manager) => {
        const contexts = (await manager.query(
          `SELECT t.worker_id, t.status AS task_status, r.status AS run_status
           FROM tasks t JOIN task_runs r ON r.task_id = t.id
           WHERE t.id = $1 AND r.id = $2 FOR UPDATE OF t, r`,
          [taskId, runId],
        )) as PlanningContextRow[];
        const context = contexts[0];
        if (!context) throw new TaskPlanNotFoundError();
        if (context.task_status !== "running")
          throw new InvalidTaskStateError("plan", context.task_status);
        if (context.run_status !== "running")
          throw new InvalidTaskRunStateError("plan", context.run_status);

        const planRows = (await manager.query(
          `INSERT INTO task_plans (task_id, run_id, summary)
           VALUES ($1, $2, $3) RETURNING ${RETURNING_PLAN}`,
          [taskId, runId, normalized.summary],
        )) as PlanRow[];
        const planRow = planRows[0];
        if (!planRow) throw new Error("Task plan insert returned no data");
        const stepRows: StepRow[] = [];
        for (const [index, step] of normalized.steps.entries()) {
          const rows = (await manager.query(
            `INSERT INTO task_plan_steps (plan_id, position, title, objective)
             VALUES ($1, $2, $3, $4) RETURNING ${RETURNING_STEP}`,
            [planRow.id, index + 1, step.title, step.objective],
          )) as StepRow[];
          const row = rows[0];
          if (!row) throw new Error("Task plan step insert returned no data");
          stepRows.push(row);
        }
        const plan = toPlan(planRow, stepRows);
        const event = await persistedEvent(
          manager,
          context.worker_id,
          taskId,
          "task.plan.created",
          {
            taskId,
            workerId: context.worker_id,
            runId,
            planId: plan.id,
            stepCount: plan.steps.length,
          },
        );
        return Object.freeze({ plan, event });
      });
    } catch (error) {
      if (databaseConstraint(error) === "task_plans_run_id_uq")
        throw new DuplicateTaskPlanError();
      throw error;
    }
  }

  async findByRun(taskId: string, runId: string): Promise<TaskPlan | undefined> {
    validateTaskId(taskId);
    validateTaskId(runId);
    const plan = await loadPlan(this.dataSource, taskId, runId);
    return plan ? toPlan(plan.row, plan.steps) : undefined;
  }

  async startStep(
    taskId: string,
    runId: string,
    stepId: string,
  ): Promise<TaskPlanMutationResult> {
    validateTaskId(taskId);
    validateTaskId(runId);
    validateTaskId(stepId);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const { row: planRow, steps } = await requireLockedPlan(manager, taskId, runId);
      if (planRow.status !== "active")
        throw new InvalidTaskPlanStateError("start a step for", planRow.status);
      const step = requireStep(steps, stepId);
      transitionTaskPlanStepState(step.status, "start");
      if (
        steps.some(
          (candidate) =>
            candidate.position < step.position && candidate.status !== "completed",
        ) ||
        steps.some(({ status }) => status === "in_progress")
      )
        throw new TaskPlanOrderError();
      const updatedRows = extractRows<StepRow>(
        await manager.query(
          `UPDATE task_plan_steps SET status = 'in_progress', started_at = now()
           WHERE id = $1 RETURNING ${RETURNING_STEP}`,
          [step.id],
        ),
      );
      const updated = updatedRows[0];
      if (!updated) throw new TaskPlanStepNotFoundError();
      return this.progressResult(
        manager,
        planRow,
        steps.map((candidate) => candidate.id === updated.id ? updated : candidate),
        updated,
      );
    });
  }

  async completeStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: CompleteTaskPlanStepInput,
  ): Promise<TaskPlanMutationResult> {
    validateTaskId(taskId);
    validateTaskId(runId);
    validateTaskId(stepId);
    validateCompleteTaskPlanStepInput(input);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const { row: planRow, steps } = await requireLockedPlan(manager, taskId, runId);
      if (planRow.status !== "active")
        throw new InvalidTaskPlanStateError("complete a step for", planRow.status);
      const step = requireStep(steps, stepId);
      transitionTaskPlanStepState(step.status, "complete");
      const updatedRows = extractRows<StepRow>(
        await manager.query(
          `UPDATE task_plan_steps SET status = 'completed', output = $2::jsonb,
             error = NULL, finished_at = now()
           WHERE id = $1 RETURNING ${RETURNING_STEP}`,
          [step.id, input.output === undefined ? null : JSON.stringify(input.output)],
        ),
      );
      const updated = updatedRows[0];
      if (!updated) throw new TaskPlanStepNotFoundError();
      const nextSteps = steps.map((candidate) =>
        candidate.id === updated.id ? updated : candidate,
      );
      const completed = nextSteps.filter(({ status }) => status === "completed").length;
      const progress = Math.floor((completed * 100) / nextSteps.length);
      const planStatus = completed === nextSteps.length
        ? transitionTaskPlanState(planRow.status, "complete")
        : planRow.status;
      const planRows = extractRows<PlanRow>(
        await manager.query(
          `UPDATE task_plans SET status = $2::task_plan_status, progress = $3,
             completed_at = CASE WHEN $2::task_plan_status = 'completed'
               THEN now() ELSE NULL END
           WHERE id = $1 RETURNING ${RETURNING_PLAN}`,
          [planRow.id, planStatus, progress],
        ),
      );
      const updatedPlan = planRows[0];
      if (!updatedPlan) throw new TaskPlanNotFoundError();
      return this.progressResult(manager, updatedPlan, nextSteps, updated);
    });
  }

  async failStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: FailTaskPlanStepInput,
  ): Promise<TaskPlanMutationResult> {
    validateTaskId(taskId);
    validateTaskId(runId);
    validateTaskId(stepId);
    validateFailTaskPlanStepInput(input);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const { row: planRow, steps } = await requireLockedPlan(manager, taskId, runId);
      if (planRow.status !== "active")
        throw new InvalidTaskPlanStateError("fail a step for", planRow.status);
      const step = requireStep(steps, stepId);
      transitionTaskPlanStepState(step.status, "fail");
      const failedRows = extractRows<StepRow>(
        await manager.query(
          `UPDATE task_plan_steps SET status = 'failed', error = $2::jsonb,
             output = NULL, finished_at = now()
           WHERE id = $1 RETURNING ${RETURNING_STEP}`,
          [step.id, JSON.stringify(input.error)],
        ),
      );
      const failed = failedRows[0];
      if (!failed) throw new TaskPlanStepNotFoundError();
      const cancelledRows = extractRows<StepRow>(
        await manager.query(
          `UPDATE task_plan_steps SET status = 'cancelled', finished_at = now()
           WHERE plan_id = $1 AND status = 'pending'
           RETURNING ${RETURNING_STEP}`,
          [planRow.id],
        ),
      );
      const changed = new Map(
        [failed, ...cancelledRows].map((candidate) => [candidate.id, candidate]),
      );
      const nextSteps = steps.map((candidate) => changed.get(candidate.id) ?? candidate);
      const planRows = extractRows<PlanRow>(
        await manager.query(
          `UPDATE task_plans SET status = $2, completed_at = now()
           WHERE id = $1 RETURNING ${RETURNING_PLAN}`,
          [planRow.id, transitionTaskPlanState(planRow.status, "fail")],
        ),
      );
      const updatedPlan = planRows[0];
      if (!updatedPlan) throw new TaskPlanNotFoundError();
      return this.progressResult(manager, updatedPlan, nextSteps, failed);
    });
  }

  private async progressResult(
    manager: EntityManager,
    planRow: PlanRow,
    steps: readonly StepRow[],
    changedStep: StepRow,
  ): Promise<TaskPlanMutationResult> {
    const workers = (await manager.query(
      "SELECT worker_id FROM tasks WHERE id = $1",
      [planRow.task_id],
    )) as Array<{ worker_id: string }>;
    const workerId = workers[0]?.worker_id;
    if (!workerId) throw new TaskPlanNotFoundError();
    const plan = toPlan(planRow, steps);
    const event = await persistedEvent(
      manager,
      workerId,
      plan.taskId,
      "task.progress",
      {
        taskId: plan.taskId,
        workerId,
        runId: plan.runId,
        planId: plan.id,
        stepId: changedStep.id,
        stepStatus: changedStep.status,
        progress: plan.progress,
        message: changedStep.title,
      },
    );
    return Object.freeze({ plan, event });
  }
}

export class TaskPlanningService {
  constructor(
    private readonly repository: TaskPlanningRepository,
    private readonly eventBus: EventBus,
  ) {}

  async create(
    taskId: string,
    runId: string,
    input: CreateTaskPlanInput,
  ): Promise<TaskPlan> {
    return this.publish(await this.repository.create(taskId, runId, input));
  }

  async get(taskId: string, runId: string): Promise<TaskPlan> {
    const plan = await this.repository.findByRun(taskId, runId);
    if (!plan) throw new TaskPlanNotFoundError();
    return plan;
  }

  async startStep(taskId: string, runId: string, stepId: string): Promise<TaskPlan> {
    return this.publish(await this.repository.startStep(taskId, runId, stepId));
  }

  async completeStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: CompleteTaskPlanStepInput = {},
  ): Promise<TaskPlan> {
    return this.publish(
      await this.repository.completeStep(taskId, runId, stepId, input),
    );
  }

  async failStep(
    taskId: string,
    runId: string,
    stepId: string,
    input: FailTaskPlanStepInput,
  ): Promise<TaskPlan> {
    return this.publish(
      await this.repository.failStep(taskId, runId, stepId, input),
    );
  }

  private async publish(result: TaskPlanMutationResult): Promise<TaskPlan> {
    await this.eventBus.publish(result.event);
    return result.plan;
  }
}
