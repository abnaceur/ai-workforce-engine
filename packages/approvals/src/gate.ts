import {
  requiresHumanApproval,
  type ToolApprovalDecision,
  type ToolApprovalGate,
  type ToolApprovalRequest,
} from "@1122/tools";
import type { DataSource } from "typeorm";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class PostgresToolApprovalGate implements ToolApprovalGate {
  constructor(private readonly dataSource: DataSource) {}

  async authorize(request: ToolApprovalRequest): Promise<ToolApprovalDecision> {
    if (!requiresHumanApproval(request.toolName, request.requiredPermissions))
      return Object.freeze({ allowed: true, code: "APPROVAL_NOT_REQUIRED" });
    const approvalId = request.context.approvalId;
    if (!approvalId || !UUID.test(approvalId))
      return Object.freeze({ allowed: false, code: "APPROVAL_REQUIRED" });
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const result = await manager.query(
        `UPDATE approval_requests a SET consumed_at = now()
         WHERE a.id = $1 AND a.worker_id = $2 AND a.task_id = $3
           AND a.run_id = $4 AND a.action = $5 AND a.status = 'approved'
           AND a.consumed_at IS NULL AND a.expires_at > now()
           AND EXISTS (
             SELECT 1 FROM tasks t JOIN task_runs r ON r.task_id = t.id
             WHERE t.id = a.task_id AND r.id = a.run_id
               AND t.status = 'running' AND r.status = 'running'
           )
         RETURNING a.id`,
        [
          approvalId,
          request.context.workerId,
          request.context.taskId,
          request.context.runId,
          request.toolName,
        ],
      );
      if (!Array.isArray(result))
        return Object.freeze({
          allowed: false,
          code: "APPROVAL_INVALID_OR_CONSUMED",
        });
      const rows = (Array.isArray(result[0]) ? result[0] : result) as Array<{
        id: string;
      }>;
      return rows[0]
        ? Object.freeze({ allowed: true, code: "APPROVAL_CONSUMED" })
        : Object.freeze({
            allowed: false,
            code: "APPROVAL_INVALID_OR_CONSUMED",
          });
    });
  }
}
