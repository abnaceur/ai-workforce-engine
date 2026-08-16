import type { DataSource } from "typeorm";
import type {
  MediaInboxItem,
  MediaProbe,
  ProcessedShort,
} from "./contracts.js";

interface Row {
  id: string;
  worker_id: string;
  workstation_id: string;
  path: string;
  sha256: string;
  probe: MediaProbe;
  status: MediaInboxItem["status"];
  error: string | null;
  created_at: Date;
  updated_at: Date;
}
const COLS =
  "id,worker_id,workstation_id,path,sha256,probe,status,error,created_at,updated_at";
function mutationRows<T>(value: unknown): T[] {
  if (!Array.isArray(value))
    throw new Error("Media mutation returned invalid data");
  return (
    Array.isArray(value[0]) && typeof value[1] === "number" ? value[0] : value
  ) as T[];
}
function item(row: Row): MediaInboxItem {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    workstationId: row.workstation_id,
    path: row.path,
    sha256: row.sha256,
    probe: Object.freeze({ ...row.probe }),
    status: row.status,
    ...(row.error ? { error: row.error } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class PostgresMediaInboxRepository {
  constructor(private readonly source: DataSource) {}
  async discover(input: {
    workerId: string;
    workstationId: string;
    path: string;
    sha256: string;
    probe: MediaProbe;
  }): Promise<MediaInboxItem> {
    const rows = mutationRows<Row>(
      await this.source.query(
        `INSERT INTO media_inbox_items(worker_id,workstation_id,path,sha256,probe) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(worker_id,sha256) DO UPDATE SET workstation_id=EXCLUDED.workstation_id RETURNING ${COLS}`,
        [
          input.workerId,
          input.workstationId,
          input.path,
          input.sha256,
          JSON.stringify(input.probe),
        ],
      ),
    );
    const row = rows[0];
    if (!row) throw new Error("Media item was not registered");
    return item(row);
  }
  async get(workerId: string, id: string): Promise<MediaInboxItem | undefined> {
    const rows = (await this.source.query(
      `SELECT ${COLS} FROM media_inbox_items WHERE id=$1 AND worker_id=$2`,
      [id, workerId],
    )) as Row[];
    return rows[0] ? item(rows[0]) : undefined;
  }
  async status(
    workerId: string,
    id: string,
    status: MediaInboxItem["status"],
    error?: string,
  ): Promise<MediaInboxItem> {
    const rows = mutationRows<Row>(
      await this.source.query(
        `UPDATE media_inbox_items SET status=$3,error=$4 WHERE id=$1 AND worker_id=$2 RETURNING ${COLS}`,
        [id, workerId, status, error ?? null],
      ),
    );
    const row = rows[0];
    if (!row) throw new Error("Media item was not found");
    return item(row);
  }
  async complete(
    workerId: string,
    id: string,
    transcript: unknown,
    shorts: readonly ProcessedShort[],
  ): Promise<MediaInboxItem> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      await manager.query(
        `UPDATE media_inbox_items SET status='approval_required',transcript=$3::jsonb WHERE id=$1 AND worker_id=$2`,
        [id, workerId, JSON.stringify(transcript)],
      );
      for (const value of shorts)
        await manager.query(
          `INSERT INTO media_short_outputs(media_item_id,path,start_ms,end_ms,title,caption) VALUES($1,$2,$3,$4,$5,$6)`,
          [
            id,
            value.path,
            value.startMs,
            value.endMs,
            value.title,
            value.caption,
          ],
        );
      const rows = (await manager.query(
        `SELECT ${COLS} FROM media_inbox_items WHERE id=$1 AND worker_id=$2`,
        [id, workerId],
      )) as Row[];
      const row = rows[0];
      if (!row) throw new Error("Media item completion failed");
      return item(row);
    });
  }
}
