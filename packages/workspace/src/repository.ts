import type { DataSource } from "typeorm";

import {
  validateWorkspaceFileInput,
  WorkspaceFileError,
  type RegisterWorkspaceFileInput,
  type WorkspaceFileCreatorType,
  type WorkspaceFileMetadata,
} from "./model.js";

interface WorkspaceFileRow {
  readonly id: string;
  readonly worker_id: string;
  readonly task_id: string | null;
  readonly path: string;
  readonly creator_type: WorkspaceFileCreatorType;
  readonly creator_id: string;
  readonly source: string;
  readonly media_type: string;
  readonly size_bytes: string;
  readonly sha256: string;
  readonly metadata: Record<string, unknown>;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ListWorkspaceFilesInput {
  readonly workerId: string;
  readonly taskId?: string;
}

export interface WorkspaceFileRepository {
  register(input: RegisterWorkspaceFileInput): Promise<WorkspaceFileMetadata>;
  findById(workerId: string, id: string): Promise<WorkspaceFileMetadata | undefined>;
  findByPath(
    workerId: string,
    path: string,
  ): Promise<WorkspaceFileMetadata | undefined>;
  list(input: ListWorkspaceFilesInput): Promise<readonly WorkspaceFileMetadata[]>;
  remove(workerId: string, id: string): Promise<boolean>;
}

const RETURNING_FILE = `
  id, worker_id, task_id, path, creator_type, creator_id, source, media_type,
  size_bytes, sha256, metadata, created_at, updated_at
`;

function toMetadata(row: WorkspaceFileRow): WorkspaceFileMetadata {
  const sizeBytes = Number(row.size_bytes);
  if (!Number.isSafeInteger(sizeBytes))
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_DATA_INVALID",
      "Stored workspace file size is invalid",
    );
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    ...(row.task_id === null ? {} : { taskId: row.task_id }),
    path: row.path,
    creator: Object.freeze({ type: row.creator_type, id: row.creator_id }),
    source: row.source,
    mediaType: row.media_type,
    sizeBytes,
    sha256: row.sha256,
    metadata: Object.freeze({ ...row.metadata }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function databaseCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as {
    readonly code?: string;
    readonly driverError?: { readonly code?: string };
  };
  return candidate.driverError?.code ?? candidate.code;
}

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_DATA_INVALID",
      "Workspace file mutation returned invalid data",
    );
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

export class PostgresWorkspaceFileRepository
  implements WorkspaceFileRepository
{
  constructor(private readonly dataSource: DataSource) {}

  async register(
    input: RegisterWorkspaceFileInput,
  ): Promise<WorkspaceFileMetadata> {
    validateWorkspaceFileInput(input);
    try {
      const rows = extractRows<WorkspaceFileRow>(
        await this.dataSource.query(
          `
          INSERT INTO workspace_files (
            worker_id, task_id, path, creator_type, creator_id, source,
            media_type, size_bytes, sha256, metadata
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
          RETURNING ${RETURNING_FILE}
          `,
          [
            input.workerId,
            input.taskId ?? null,
            input.path,
            input.creator.type,
            input.creator.id,
            input.source,
            input.mediaType,
            input.sizeBytes,
            input.sha256,
            JSON.stringify(input.metadata ?? {}),
          ],
        ),
      );
      const row = rows[0];
      if (!row)
        throw new WorkspaceFileError(
          "WORKSPACE_FILE_DATA_INVALID",
          "Workspace file insert returned no data",
        );
      return toMetadata(row);
    } catch (error) {
      const code = databaseCode(error);
      if (code === "23505")
        throw new WorkspaceFileError(
          "WORKSPACE_FILE_CONFLICT",
          "An active file already exists at this workspace path",
        );
      if (code === "23503")
        throw new WorkspaceFileError(
          "WORKSPACE_FILE_REFERENCE_INVALID",
          "Workspace file references are invalid",
        );
      throw error;
    }
  }

  async findById(
    workerId: string,
    id: string,
  ): Promise<WorkspaceFileMetadata | undefined> {
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_FILE} FROM workspace_files
       WHERE id = $1 AND worker_id = $2 AND deleted_at IS NULL`,
      [id, workerId],
    )) as WorkspaceFileRow[];
    return rows[0] ? toMetadata(rows[0]) : undefined;
  }

  async findByPath(
    workerId: string,
    path: string,
  ): Promise<WorkspaceFileMetadata | undefined> {
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_FILE} FROM workspace_files
       WHERE worker_id = $1 AND path = $2 AND deleted_at IS NULL`,
      [workerId, path],
    )) as WorkspaceFileRow[];
    return rows[0] ? toMetadata(rows[0]) : undefined;
  }

  async list(
    input: ListWorkspaceFilesInput,
  ): Promise<readonly WorkspaceFileMetadata[]> {
    const rows = (await this.dataSource.query(
      `SELECT ${RETURNING_FILE} FROM workspace_files
       WHERE worker_id = $1 AND deleted_at IS NULL
         AND ($2::uuid IS NULL OR task_id = $2)
       ORDER BY created_at ASC, id ASC`,
      [input.workerId, input.taskId ?? null],
    )) as WorkspaceFileRow[];
    return Object.freeze(rows.map(toMetadata));
  }

  async remove(workerId: string, id: string): Promise<boolean> {
    const rows = extractRows<{ id: string }>(
      await this.dataSource.query(
        `UPDATE workspace_files SET deleted_at = now()
         WHERE id = $1 AND worker_id = $2 AND deleted_at IS NULL
         RETURNING id`,
        [id, workerId],
      ),
    );
    return rows.length === 1;
  }
}
