import {
  createDomainEvent,
  type AnyDomainEvent,
  type EventDataMap,
} from "@1122/events";
import type { DataSource, EntityManager } from "typeorm";

import type {
  ApprovalRequest,
  ApprovalStatus,
  CreateApprovalRequestInput,
  ResolveApprovalInput,
} from "./contracts.js";
import {
  ApprovalConflictError,
  ApprovalContextError,
  ApprovalNotExpiredError,
  ApprovalNotFoundError,
} from "./errors.js";
import {
  transitionApprovalState,
  type ApprovalAction,
} from "./state-machine.js";
import {
  normalizeCreateApprovalInput,
  normalizeResolutionInput,
  validateApprovalId,
} from "./validation.js";

interface ApprovalRow {
  readonly id: string;
  readonly worker_id: string;
  readonly task_id: string;
  readonly run_id: string;
  readonly action: string;
  readonly resource_type: string;
  readonly resource_id: string | null;
  readonly reason: string;
  readonly request_summary: Record<string, never>;
  readonly status: ApprovalStatus;
  readonly expires_at: Date;
  readonly resolved_at: Date | null;
  readonly resolved_by: string | null;
  readonly resolution_note: string | null;
  readonly consumed_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ApprovalMutationResult {
  readonly approval: ApprovalRequest;
  readonly events: readonly AnyDomainEvent[];
}

export interface ApprovalRepository {
  request(input: CreateApprovalRequestInput): Promise<ApprovalMutationResult>;
  findById(id: string): Promise<ApprovalRequest | undefined>;
  listPending(workerId: string): Promise<readonly ApprovalRequest[]>;
  approve(
    id: string,
    input: ResolveApprovalInput,
    now?: Date,
  ): Promise<ApprovalMutationResult>;
  reject(
    id: string,
    input: ResolveApprovalInput,
    now?: Date,
  ): Promise<ApprovalMutationResult>;
  expire(id: string, now?: Date): Promise<ApprovalMutationResult>;
}

const RETURNING_APPROVAL = `
  id, worker_id, task_id, run_id, action, resource_type, resource_id, reason,
  request_summary, status, expires_at, resolved_at, resolved_by,
  resolution_note, consumed_at, created_at, updated_at
`;

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result)) throw new Error("Approval mutation returned invalid data");
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

function toApproval(row: ApprovalRow): ApprovalRequest {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    taskId: row.task_id,
    runId: row.run_id,
    action: row.action,
    resourceType: row.resource_type,
    ...(row.resource_id === null ? {} : { resourceId: row.resource_id }),
    reason: row.reason,
    requestSummary: Object.freeze({ ...row.request_summary }),
    status: row.status,
    expiresAt: row.expires_at,
    ...(row.resolved_at === null ? {} : { resolvedAt: row.resolved_at }),
    ...(row.resolved_by === null ? {} : { resolvedBy: row.resolved_by }),
    ...(row.resolution_note === null
      ? {}
      : { resolutionNote: row.resolution_note }),
    ...(row.consumed_at === null ? {} : { consumedAt: row.consumed_at }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function databaseConstraint(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as {
    readonly constraint?: string;
    readonly driverError?: { readonly constraint?: string };
  };
  return value.driverError?.constraint ?? value.constraint;
}

async function approvalEvent<
  Type extends
    | "approval.required"
    | "approval.approved"
    | "approval.rejected"
    | "approval.expired",
>(
  manager: EntityManager,
  approval: ApprovalRequest,
  type: Type,
  data: EventDataMap[Type],
): Promise<AnyDomainEvent> {
  const rows = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, sequence, occurred_at`,
    [
      approval.workerId,
      approval.taskId,
      type,
      JSON.stringify({ schemaVersion: 1, ...data }),
    ],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = rows[0];
  if (!row) throw new Error("Approval event insert returned no data");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "approval", id: approval.id },
    correlation: {
      workerId: approval.workerId,
      taskId: approval.taskId,
      runId: approval.runId,
      approvalId: approval.id,
    },
    data,
  }) as AnyDomainEvent;
}

async function taskStateEvent<Type extends "task.waiting" | "task.resumed">(
  manager: EntityManager,
  approval: ApprovalRequest,
  type: Type,
  data: EventDataMap[Type],
): Promise<AnyDomainEvent> {
  const rows = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING id, sequence, occurred_at`,
    [
      approval.workerId,
      approval.taskId,
      type,
      JSON.stringify({ schemaVersion: 1, ...data }),
    ],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = rows[0];
  if (!row) throw new Error("Approval task event insert returned no data");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "task", id: approval.taskId },
    correlation: {
      workerId: approval.workerId,
      taskId: approval.taskId,
      runId: approval.runId,
      approvalId: approval.id,
    },
    data,
  }) as AnyDomainEvent;
}

export class PostgresApprovalRepository implements ApprovalRepository {
  constructor(private readonly dataSource: DataSource) {}

  async request(input: CreateApprovalRequestInput): Promise<ApprovalMutationResult> {
    const normalized = normalizeCreateApprovalInput(input);
    try {
      return await this.dataSource.transaction("READ COMMITTED", async (manager) => {
        const contexts = (await manager.query(
          `SELECT t.status AS task_status, r.status AS run_status
           FROM tasks t JOIN task_runs r ON r.task_id = t.id
           WHERE t.id = $1 AND t.worker_id = $2 AND r.id = $3
           FOR UPDATE OF t, r`,
          [normalized.taskId, normalized.workerId, normalized.runId],
        )) as Array<{ task_status: string; run_status: string }>;
        const context = contexts[0];
        if (
          !context ||
          context.task_status !== "running" ||
          context.run_status !== "running"
        )
          throw new ApprovalContextError();
        const rows = (await manager.query(
          `INSERT INTO approval_requests (
             worker_id, task_id, run_id, action, resource_type, resource_id,
             reason, request_summary, expires_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
           RETURNING ${RETURNING_APPROVAL}`,
          [
            normalized.workerId,
            normalized.taskId,
            normalized.runId,
            normalized.action,
            normalized.resourceType,
            normalized.resourceId ?? null,
            normalized.reason,
            JSON.stringify(normalized.requestSummary),
            normalized.expiresAt,
          ],
        )) as ApprovalRow[];
        const row = rows[0];
        if (!row) throw new Error("Approval insert returned no data");
        await manager.query("UPDATE tasks SET status = 'waiting' WHERE id = $1", [
          normalized.taskId,
        ]);
        await manager.query(
          "UPDATE task_runs SET status = 'waiting' WHERE id = $1",
          [normalized.runId],
        );
        const approval = toApproval(row);
        const waitingEvent = await taskStateEvent(
          manager,
          approval,
          "task.waiting",
          {
            taskId: approval.taskId,
            workerId: approval.workerId,
            runId: approval.runId,
            reason: `Approval required: ${approval.action}`,
          },
        );
        const approvalRequiredEvent = await approvalEvent(
          manager,
          approval,
          "approval.required",
          {
            approvalId: approval.id,
            workerId: approval.workerId,
            taskId: approval.taskId,
            runId: approval.runId,
            action: approval.action,
            expiresAt: approval.expiresAt.toISOString(),
          },
        );
        return Object.freeze({
          approval,
          events: Object.freeze([waitingEvent, approvalRequiredEvent]),
        });
      });
    } catch (error) {
      if (databaseConstraint(error) === "approval_requests_one_pending_run_uq")
        throw new ApprovalConflictError();
      throw error;
    }
  }

  async findById(id: string): Promise<ApprovalRequest | undefined> {
    validateApprovalId(id);
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_APPROVAL} FROM approval_requests WHERE id = $1`,
      [id],
    )) as ApprovalRow[];
    return rows[0] ? toApproval(rows[0]) : undefined;
  }

  async listPending(workerId: string): Promise<readonly ApprovalRequest[]> {
    validateApprovalId(workerId);
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_APPROVAL} FROM approval_requests
       WHERE worker_id = $1 AND status = 'approval_required'
       ORDER BY created_at, id`,
      [workerId],
    )) as ApprovalRow[];
    return Object.freeze(rows.map(toApproval));
  }

  approve(
    id: string,
    input: ResolveApprovalInput,
    now = new Date(),
  ): Promise<ApprovalMutationResult> {
    return this.resolve(id, "approve", normalizeResolutionInput(input), now);
  }

  reject(
    id: string,
    input: ResolveApprovalInput,
    now = new Date(),
  ): Promise<ApprovalMutationResult> {
    return this.resolve(id, "reject", normalizeResolutionInput(input), now);
  }

  expire(id: string, now = new Date()): Promise<ApprovalMutationResult> {
    return this.resolve(id, "expire", undefined, now);
  }

  private async resolve(
    id: string,
    requestedAction: ApprovalAction,
    input: ResolveApprovalInput | undefined,
    now: Date,
  ): Promise<ApprovalMutationResult> {
    validateApprovalId(id);
    if (!Number.isFinite(now.getTime())) throw new ApprovalNotExpiredError();
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const rows = (await manager.query(
        `SELECT ${RETURNING_APPROVAL} FROM approval_requests
         WHERE id = $1 FOR UPDATE`,
        [id],
      )) as ApprovalRow[];
      const row = rows[0];
      if (!row) throw new ApprovalNotFoundError();
      let action = requestedAction;
      if (requestedAction === "expire" && row.expires_at.getTime() > now.getTime())
        throw new ApprovalNotExpiredError();
      if (requestedAction !== "expire" && row.expires_at.getTime() <= now.getTime())
        action = "expire";
      const status = transitionApprovalState(row.status, action);
      const contexts = (await manager.query(
        `SELECT t.status AS task_status, r.status AS run_status
         FROM tasks t JOIN task_runs r ON r.task_id = t.id
         WHERE t.id = $1 AND r.id = $2 FOR UPDATE OF t, r`,
        [row.task_id, row.run_id],
      )) as Array<{ task_status: string; run_status: string }>;
      const context = contexts[0];
      if (
        !context ||
        context.task_status !== "waiting" ||
        context.run_status !== "waiting"
      )
        throw new ApprovalContextError();
      const updatedRows = extractRows<ApprovalRow>(
        await manager.query(
          `UPDATE approval_requests SET status = $2::approval_status,
             resolved_at = $3, resolved_by = $4, resolution_note = $5
           WHERE id = $1 RETURNING ${RETURNING_APPROVAL}`,
          [
            id,
            status,
            now,
            input?.operatorId ?? null,
            input?.note ?? null,
          ],
        ),
      );
      const updated = updatedRows[0];
      if (!updated) throw new ApprovalNotFoundError();
      await manager.query("UPDATE tasks SET status = 'running' WHERE id = $1", [
        row.task_id,
      ]);
      await manager.query(
        "UPDATE task_runs SET status = 'running' WHERE id = $1",
        [row.run_id],
      );
      const approval = toApproval(updated);
      const identity = {
        approvalId: approval.id,
        workerId: approval.workerId,
        taskId: approval.taskId,
        runId: approval.runId,
      };
      const resolutionEvent = action === "approve"
        ? await approvalEvent(manager, approval, "approval.approved", {
            ...identity,
            operatorId: input?.operatorId ?? "",
          })
        : action === "reject"
          ? await approvalEvent(manager, approval, "approval.rejected", {
              ...identity,
              operatorId: input?.operatorId ?? "",
            })
          : await approvalEvent(manager, approval, "approval.expired", identity);
      const resumedEvent = await taskStateEvent(
        manager,
        approval,
        "task.resumed",
        {
          taskId: approval.taskId,
          workerId: approval.workerId,
          runId: approval.runId,
        },
      );
      return Object.freeze({
        approval,
        events: Object.freeze([resolutionEvent, resumedEvent]),
      });
    });
  }
}
