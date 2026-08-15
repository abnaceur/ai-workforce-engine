import { createDomainEvent, type AnyDomainEvent } from "@1122/events";
import type { JsonValue } from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";

import type {
  CreateMemoryInput,
  MemoryClass,
  MemoryEntry,
  RetrievedMemory,
  RetrieveMemoryInput,
} from "./contracts.js";
import { MemoryNotFoundError, MemoryReferenceError } from "./errors.js";
import {
  normalizeCreateMemoryInput,
  normalizeRetrieveMemoryInput,
  validateMemoryId,
} from "./validation.js";

interface MemoryRow {
  readonly id: string;
  readonly worker_id: string;
  readonly task_id: string | null;
  readonly class: MemoryClass;
  readonly source: string;
  readonly content: string;
  readonly importance: number;
  readonly tags: string[];
  readonly metadata: Record<string, JsonValue>;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly deleted_at: Date | null;
  readonly relevance?: number | string;
}

export interface MemoryMutationResult {
  readonly entry: MemoryEntry;
  readonly event: AnyDomainEvent;
}

export interface MemoryRepository {
  create(input: CreateMemoryInput): Promise<MemoryMutationResult>;
  findById(workerId: string, id: string): Promise<MemoryEntry | undefined>;
  retrieve(input: RetrieveMemoryInput): Promise<readonly RetrievedMemory[]>;
  remove(workerId: string, id: string): Promise<MemoryMutationResult>;
}

const RETURNING = `
  id, worker_id, task_id, class, source, content, importance, tags, metadata,
  created_at, updated_at, deleted_at
`;

function rows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result)) throw new Error("Memory mutation returned invalid data");
  return (Array.isArray(result[0]) && typeof result[1] === "number"
    ? result[0]
    : result) as Row[];
}

function entry(row: MemoryRow): MemoryEntry {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    ...(row.task_id === null ? {} : { taskId: row.task_id }),
    class: row.class,
    source: row.source,
    content: row.content,
    importance: Number(row.importance),
    tags: Object.freeze([...row.tags]),
    metadata: Object.freeze({ ...row.metadata }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.deleted_at === null ? {} : { deletedAt: row.deleted_at }),
  });
}

function constraint(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as {
    readonly code?: string;
    readonly driverError?: { readonly code?: string };
  };
  return value.driverError?.code ?? value.code;
}

async function memoryEvent(
  manager: EntityManager,
  value: MemoryEntry,
  type: "memory.created" | "memory.deleted",
): Promise<AnyDomainEvent> {
  const data = {
    memoryId: value.id,
    workerId: value.workerId,
    ...(value.taskId ? { taskId: value.taskId } : {}),
    class: value.class,
  };
  const saved = (await manager.query(
    `INSERT INTO worker_events (worker_id, task_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb) RETURNING id, sequence, occurred_at`,
    [value.workerId, value.taskId ?? null, type, JSON.stringify({ schemaVersion: 1, ...data })],
  )) as Array<{ id: string; sequence: string; occurred_at: Date }>;
  const row = saved[0];
  if (!row) throw new Error("Memory event insert returned no data");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "memory", id: value.id },
    correlation: {
      workerId: value.workerId,
      ...(value.taskId ? { taskId: value.taskId } : {}),
    },
    data,
  });
}

export class PostgresMemoryRepository implements MemoryRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(input: CreateMemoryInput): Promise<MemoryMutationResult> {
    const normalized = normalizeCreateMemoryInput(input);
    try {
      return await this.dataSource.transaction("READ COMMITTED", async (manager) => {
        const workers = (await manager.query(
          "SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL FOR SHARE",
          [normalized.workerId],
        )) as Array<{ id: string }>;
        if (!workers[0]) throw new MemoryReferenceError();
        const inserted = (await manager.query(
          `INSERT INTO memory_entries (
             worker_id, task_id, class, source, content, importance, tags, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8::jsonb)
           RETURNING ${RETURNING}`,
          [
            normalized.workerId,
            normalized.taskId ?? null,
            normalized.class,
            normalized.source,
            normalized.content,
            normalized.importance,
            normalized.tags,
            JSON.stringify(normalized.metadata),
          ],
        )) as MemoryRow[];
        const row = inserted[0];
        if (!row) throw new Error("Memory insert returned no data");
        const value = entry(row);
        return Object.freeze({
          entry: value,
          event: await memoryEvent(manager, value, "memory.created"),
        });
      });
    } catch (error) {
      if (error instanceof MemoryReferenceError || constraint(error) === "23503")
        throw new MemoryReferenceError();
      throw error;
    }
  }

  async findById(workerId: string, id: string): Promise<MemoryEntry | undefined> {
    validateMemoryId(workerId);
    validateMemoryId(id);
    const result = (await this.dataSource.query(
      `SELECT ${RETURNING} FROM memory_entries
       WHERE id = $1 AND worker_id = $2 AND deleted_at IS NULL`,
      [id, workerId],
    )) as MemoryRow[];
    return result[0] ? entry(result[0]) : undefined;
  }

  async retrieve(input: RetrieveMemoryInput): Promise<readonly RetrievedMemory[]> {
    const value = normalizeRetrieveMemoryInput(input);
    const result = (await this.dataSource.query(
      `WITH query AS (
         SELECT CASE WHEN $2 = '' THEN ''::tsquery ELSE
           to_tsquery(
             'simple',
             array_to_string(
               tsvector_to_array(to_tsvector('simple', $2)),
               ' | '
             )
           )
         END AS terms
       )
       SELECT ${RETURNING},
         (
           0.60 * ts_rank_cd(to_tsvector('simple', content), query.terms)
           + 0.25 * importance
           + 0.10 * CASE WHEN tags && $4::text[] THEN 1 ELSE 0 END
           + 0.05 / (1 + GREATEST(EXTRACT(EPOCH FROM (now() - created_at)), 0) / 2592000)
         )::double precision AS relevance
       FROM memory_entries, query
       WHERE worker_id = $1 AND deleted_at IS NULL
         AND (cardinality($3::memory_class[]) = 0 OR class = ANY($3::memory_class[]))
         AND importance >= $5
         AND (
           ($2 <> '' AND to_tsvector('simple', content) @@ query.terms)
           OR (cardinality($4::text[]) > 0 AND tags && $4::text[])
         )
       ORDER BY relevance DESC, importance DESC, created_at DESC, id
       LIMIT $6`,
      [
        value.workerId,
        value.query,
        value.classes,
        value.tags,
        value.minimumImportance,
        value.limit,
      ],
    )) as MemoryRow[];
    return Object.freeze(result.map((row) => Object.freeze({
      entry: entry(row),
      relevance: Number(row.relevance ?? 0),
    })));
  }

  async remove(workerId: string, id: string): Promise<MemoryMutationResult> {
    validateMemoryId(workerId);
    validateMemoryId(id);
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const result = rows<MemoryRow>(await manager.query(
        `UPDATE memory_entries SET deleted_at = now()
         WHERE id = $1 AND worker_id = $2 AND deleted_at IS NULL
         RETURNING ${RETURNING}`,
        [id, workerId],
      ));
      const row = result[0];
      if (!row) throw new MemoryNotFoundError();
      const value = entry(row);
      return Object.freeze({
        entry: value,
        event: await memoryEvent(manager, value, "memory.deleted"),
      });
    });
  }
}
