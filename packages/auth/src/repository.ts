import type { ToolAuthorizationRequest, ToolAuthorizer } from "@1122/tools";
import type { DataSource } from "typeorm";

import {
  evaluateToolPermissions,
  type ApplicablePermissionPolicy,
  type PermissionEffect,
  type PermissionScope,
} from "./evaluator.js";

export interface PermissionPolicy {
  readonly id: string;
  readonly scope: PermissionScope;
  readonly scopeId?: string;
  readonly permission: string;
  readonly effect: PermissionEffect;
  readonly createdAt: Date;
}

interface PolicyRow {
  readonly id: string;
  readonly scope: PermissionScope;
  readonly scope_id: string | null;
  readonly permission: string;
  readonly effect: PermissionEffect;
  readonly created_at: Date;
}

function toPolicy(row: PolicyRow): PermissionPolicy {
  return Object.freeze({
    id: row.id,
    scope: row.scope,
    ...(row.scope_id === null ? {} : { scopeId: row.scope_id }),
    permission: row.permission,
    effect: row.effect,
    createdAt: row.created_at,
  });
}

export class PostgresPermissionPolicyRepository {
  constructor(private readonly dataSource: DataSource) {}

  async set(
    scope: PermissionScope,
    scopeId: string | undefined,
    permission: string,
    effect: PermissionEffect,
  ): Promise<PermissionPolicy> {
    const rows = (await this.dataSource.query(
      `
        INSERT INTO permission_policies (scope, scope_id, permission, effect)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (scope, scope_id, permission)
          DO UPDATE SET effect = EXCLUDED.effect
        RETURNING id, scope, scope_id, permission, effect, created_at
      `,
      [scope, scopeId ?? null, permission, effect],
    )) as PolicyRow[];
    const row = rows[0];
    if (!row) throw new Error("Permission policy write did not return a row");
    return toPolicy(row);
  }

  async remove(
    scope: PermissionScope,
    scopeId: string | undefined,
    permission: string,
  ): Promise<void> {
    await this.dataSource.query(
      `
        DELETE FROM permission_policies
        WHERE scope = $1 AND scope_id IS NOT DISTINCT FROM $2 AND permission = $3
      `,
      [scope, scopeId ?? null, permission],
    );
  }
}

interface ExecutionContextRow {
  readonly domain_id: string;
}

interface AssignmentRow {
  readonly assigned_permissions: string[];
  readonly declared_permissions: string[];
}

export class PostgresToolAuthorizer implements ToolAuthorizer {
  constructor(private readonly dataSource: DataSource) {}

  async authorize(request: ToolAuthorizationRequest) {
    const { context } = request;
    const contexts = (await this.dataSource.query(
      `
        SELECT workers.domain_id
        FROM workers
        INNER JOIN tasks ON tasks.worker_id = workers.id
        WHERE workers.id = $1 AND workers.deleted_at IS NULL
          AND workers.status IN ('working', 'waiting', 'meeting')
          AND tasks.id = $2 AND tasks.status IN ('running', 'waiting')
      `,
      [context.workerId, context.taskId],
    )) as ExecutionContextRow[];
    const execution = contexts[0];
    if (!execution)
      return Object.freeze({ allowed: false, code: "CONTEXT_INVALID" });

    const assignments = (await this.dataSource.query(
      `
        SELECT
          worker_tools.permissions AS assigned_permissions,
          tools.permissions AS declared_permissions
        FROM worker_tools
        INNER JOIN tools ON tools.id = worker_tools.tool_id
        WHERE worker_tools.worker_id = $1
          AND tools.slug = $2 AND tools.deleted_at IS NULL
        ORDER BY tools.version DESC
      `,
      [context.workerId, request.toolName],
    )) as AssignmentRow[];
    if (assignments.length !== 1)
      return Object.freeze({
        allowed: false,
        code:
          assignments.length === 0
            ? "TOOL_NOT_ASSIGNED"
            : "TOOL_ASSIGNMENT_AMBIGUOUS",
      });
    const assignment = assignments[0];
    if (!assignment)
      return Object.freeze({ allowed: false, code: "TOOL_NOT_ASSIGNED" });

    const rows = (await this.dataSource.query(
      `
        SELECT scope, permission, effect
        FROM permission_policies
        WHERE (scope = 'platform' AND scope_id IS NULL)
          OR (scope = 'domain' AND scope_id = $1)
          OR (scope = 'worker' AND scope_id = $2)
          OR (scope = 'task' AND scope_id = $3)
      `,
      [execution.domain_id, context.workerId, context.taskId],
    )) as ApplicablePermissionPolicy[];
    return evaluateToolPermissions({
      requiredPermissions: request.requiredPermissions,
      declaredToolPermissions: assignment.declared_permissions,
      assignedToolPermissions: assignment.assigned_permissions,
      policies: rows,
    });
  }
}
