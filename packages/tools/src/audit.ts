import type { DataSource } from "typeorm";

import type { ToolAuditRecord, ToolAuditStore } from "./contracts.js";

export class PostgresToolAuditStore implements ToolAuditStore {
  constructor(private readonly dataSource: DataSource) {}

  async record(record: ToolAuditRecord): Promise<void> {
    await this.dataSource.query(
      `
        INSERT INTO audit_logs (
          actor_type, actor_id, worker_id, task_id, action,
          resource_type, resource_id, result, metadata
        )
        VALUES (
          'worker', $1::text, $1::uuid, $2::uuid, 'tool.execute',
          'tool', $3, $4, $5::jsonb
        )
      `,
      [
        record.workerId,
        record.taskId,
        record.toolName,
        record.result,
        JSON.stringify({
          toolCallId: record.toolCallId,
          runId: record.runId,
          durationMs: record.durationMs,
          ...(record.errorClass === undefined
            ? {}
            : { errorClass: record.errorClass }),
          ...(record.denialCode === undefined
            ? {}
            : { denialCode: record.denialCode }),
        }),
      ],
    );
  }
}
