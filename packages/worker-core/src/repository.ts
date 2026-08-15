import type {
  CreateWorkerInput,
  UpdateWorkerInput,
  Worker,
  WorkerStatus,
} from "@1122/worker-protocol";
import type { DataSource } from "typeorm";

import {
  DuplicateWorkerSlugError,
  InvalidWorkerReferenceError,
} from "./errors.js";

interface WorkerRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: string;
  readonly description: string | null;
  readonly domain_id: string;
  readonly avatar_id: string | null;
  readonly voice_id: string | null;
  readonly runtime_profile_id: string;
  readonly workstation_profile_id: string | null;
  readonly status: WorkerStatus;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface WorkerRepository {
  create(input: CreateWorkerInput): Promise<Worker>;
  list(): Promise<readonly Worker[]>;
  findById(id: string): Promise<Worker | undefined>;
  update(id: string, input: UpdateWorkerInput): Promise<Worker | undefined>;
  softDelete(
    id: string,
    expected: WorkerStatus,
    eventType?: string,
  ): Promise<boolean>;
  transitionStatus(
    id: string,
    expected: WorkerStatus,
    target: WorkerStatus,
    eventType: string,
  ): Promise<Worker | undefined>;
}

function toWorker(row: WorkerRow): Worker {
  return Object.freeze({
    id: row.id,
    slug: row.slug,
    name: row.name,
    role: row.role,
    ...(row.description === null ? {} : { description: row.description }),
    domainId: row.domain_id,
    ...(row.avatar_id === null ? {} : { avatarId: row.avatar_id }),
    ...(row.voice_id === null ? {} : { voiceId: row.voice_id }),
    runtimeProfileId: row.runtime_profile_id,
    ...(row.workstation_profile_id === null
      ? {}
      : { workstationProfileId: row.workstation_profile_id }),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function databaseErrorDetails(error: unknown): {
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

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Database mutation returned an unexpected result");
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

function translateWriteError(error: unknown, slug?: string): never {
  const details = databaseErrorDetails(error);
  if (
    details.code === "23505" &&
    details.constraint === "workers_active_slug_uq"
  )
    throw new DuplicateWorkerSlugError(slug ?? "requested");
  if (details.code === "23503") throw new InvalidWorkerReferenceError();
  throw error;
}

const RETURNING_WORKER = `
  id, slug, name, role, description, domain_id, avatar_id, voice_id,
  runtime_profile_id, workstation_profile_id, status, created_at, updated_at
`;

export class PostgresWorkerRepository implements WorkerRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(input: CreateWorkerInput): Promise<Worker> {
    try {
      const result = await this.dataSource.query(
        `
          INSERT INTO workers (
            slug, name, role, description, domain_id, avatar_id, voice_id,
            runtime_profile_id, workstation_profile_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING ${RETURNING_WORKER}
        `,
        [
          input.slug,
          input.name,
          input.role,
          input.description ?? null,
          input.domainId,
          input.avatarId ?? null,
          input.voiceId ?? null,
          input.runtimeProfileId,
          input.workstationProfileId ?? null,
        ],
      );
      const rows = extractRows<WorkerRow>(result);
      const worker = rows[0];
      if (!worker) throw new Error("Worker insert did not return a row");
      return toWorker(worker);
    } catch (error) {
      translateWriteError(error, input.slug);
    }
  }

  async list(): Promise<readonly Worker[]> {
    const rows = (await this.dataSource.query(`
      SELECT ${RETURNING_WORKER}
      FROM workers
      WHERE deleted_at IS NULL
      ORDER BY created_at ASC, id ASC
    `)) as WorkerRow[];
    return Object.freeze(rows.map(toWorker));
  }

  async findById(id: string): Promise<Worker | undefined> {
    const rows = (await this.dataSource.query(
      `
        SELECT ${RETURNING_WORKER}
        FROM workers
        WHERE id = $1 AND deleted_at IS NULL
      `,
      [id],
    )) as WorkerRow[];
    const worker = rows[0];
    return worker ? toWorker(worker) : undefined;
  }

  async update(
    id: string,
    input: UpdateWorkerInput,
  ): Promise<Worker | undefined> {
    const columns: Readonly<Record<keyof UpdateWorkerInput, string>> = {
      slug: "slug",
      name: "name",
      role: "role",
      description: "description",
      domainId: "domain_id",
      avatarId: "avatar_id",
      voiceId: "voice_id",
      runtimeProfileId: "runtime_profile_id",
      workstationProfileId: "workstation_profile_id",
    };
    const entries = Object.entries(input).filter(
      (entry): entry is [keyof UpdateWorkerInput, string | null] =>
        entry[1] !== undefined,
    );
    if (entries.length === 0) return this.findById(id);

    const values = entries.map(([, value]) => value);
    const assignments = entries.map(
      ([key], index) => `${columns[key]} = $${index + 2}`,
    );

    try {
      const result = await this.dataSource.query(
        `
          UPDATE workers
          SET ${assignments.join(", ")}
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING ${RETURNING_WORKER}
        `,
        [id, ...values],
      );
      const rows = extractRows<WorkerRow>(result);
      const worker = rows[0];
      return worker ? toWorker(worker) : undefined;
    } catch (error) {
      translateWriteError(error, input.slug);
    }
  }

  async softDelete(
    id: string,
    expected: WorkerStatus,
    eventType?: string,
  ): Promise<boolean> {
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const result = await manager.query(
        `
          UPDATE workers
          SET deleted_at = now(), status = 'offline'
          WHERE id = $1 AND status = $2 AND deleted_at IS NULL
          RETURNING id
        `,
        [id, expected],
      );
      const rows = extractRows<{ id: string }>(result);
      if (rows.length !== 1) return false;
      if (eventType)
        await manager.query(
          `
            INSERT INTO worker_events (worker_id, type, payload)
            VALUES ($1, $2, $3::jsonb)
          `,
          [
            id,
            eventType,
            JSON.stringify({
              schemaVersion: 1,
              from: expected,
              to: "offline",
            }),
          ],
        );
      return true;
    });
  }

  async transitionStatus(
    id: string,
    expected: WorkerStatus,
    target: WorkerStatus,
    eventType: string,
  ): Promise<Worker | undefined> {
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const result = await manager.query(
        `
          UPDATE workers
          SET status = $2
          WHERE id = $1 AND status = $3 AND deleted_at IS NULL
          RETURNING ${RETURNING_WORKER}
        `,
        [id, target, expected],
      );
      const rows = extractRows<WorkerRow>(result);
      const worker = rows[0];
      if (!worker) return undefined;

      await manager.query(
        `
          INSERT INTO worker_events (worker_id, type, payload)
          VALUES ($1, $2, $3::jsonb)
        `,
        [
          id,
          eventType,
          JSON.stringify({ schemaVersion: 1, from: expected, to: target }),
        ],
      );
      return toWorker(worker);
    });
  }
}
