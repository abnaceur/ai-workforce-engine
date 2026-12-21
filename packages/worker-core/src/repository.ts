import {
  createDomainEvent,
  type AnyDomainEvent,
  type DomainEvent,
  type EventDataMap,
  type EventType,
  type WorkerLifecycleEventType,
} from "@1122/events";
import type {
  CreateWorkerInput,
  UpdateWorkerInput,
  Worker,
  WorkerStatus,
} from "@1122/worker-protocol";
import type { DataSource, EntityManager } from "typeorm";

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
  readonly language_code: "en" | "ar" | "ar-AE";
  readonly environment_id: "studio" | "workspace-1122";
  readonly runtime_profile_id: string;
  readonly workstation_profile_id: string | null;
  readonly status: WorkerStatus;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface WorkerMutationResult {
  readonly worker: Worker;
  readonly event: AnyDomainEvent;
}

export interface WorkerDeleteResult {
  readonly deleted: boolean;
  readonly event?: AnyDomainEvent;
}

export interface WorkerRepository {
  create(input: CreateWorkerInput): Promise<WorkerMutationResult>;
  list(): Promise<readonly Worker[]>;
  findById(id: string): Promise<Worker | undefined>;
  update(id: string, input: UpdateWorkerInput): Promise<Worker | undefined>;
  isReadyForActivation(id: string): Promise<boolean>;
  softDelete(
    id: string,
    expected: WorkerStatus,
    eventType?: WorkerLifecycleEventType,
  ): Promise<WorkerDeleteResult>;
  transitionStatus(
    id: string,
    expected: WorkerStatus,
    target: WorkerStatus,
    eventType: WorkerLifecycleEventType,
  ): Promise<WorkerMutationResult | undefined>;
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
    languageCode: row.language_code,
    environmentId: row.environment_id,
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

type WorkerEventType = Extract<EventType, `worker.${string}`>;

interface WorkerEventRow {
  readonly id: string;
  readonly sequence: string;
  readonly occurred_at: Date;
}

async function insertWorkerEvent<Type extends WorkerEventType>(
  manager: EntityManager,
  workerId: string,
  type: Type,
  data: EventDataMap[Type],
): Promise<DomainEvent<Type>> {
  const rows = (await manager.query(
    `
      INSERT INTO worker_events (worker_id, type, payload)
      VALUES ($1, $2, $3::jsonb)
      RETURNING id, sequence, occurred_at
    `,
    [workerId, type, JSON.stringify({ schemaVersion: 1, ...data })],
  )) as WorkerEventRow[];
  const row = rows[0];
  if (!row) throw new Error("Worker event insert did not return a row");
  return createDomainEvent({
    id: row.id,
    sequence: row.sequence,
    type,
    occurredAt: row.occurred_at,
    subject: { kind: "worker", id: workerId },
    correlation: { workerId },
    data,
  });
}

async function requireActiveDomain(
  manager: EntityManager,
  domainId: string,
): Promise<void> {
  const rows = (await manager.query(
    `
      SELECT id FROM domains
      WHERE id = $1 AND deleted_at IS NULL
      FOR SHARE
    `,
    [domainId],
  )) as Array<{ id: string }>;
  if (!rows[0]) throw new InvalidWorkerReferenceError();
}

async function requireActiveAvatar(
  manager: EntityManager,
  avatarId: string,
): Promise<void> {
  const rows = (await manager.query(
    `SELECT id FROM avatars WHERE id = $1 AND deleted_at IS NULL FOR SHARE`,
    [avatarId],
  )) as Array<{ id: string }>;
  if (!rows[0]) throw new InvalidWorkerReferenceError();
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
  id, slug, name, role, description, domain_id, avatar_id, voice_id, language_code, environment_id,
  runtime_profile_id, workstation_profile_id, status, created_at, updated_at
`;

export class PostgresWorkerRepository implements WorkerRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(input: CreateWorkerInput): Promise<WorkerMutationResult> {
    try {
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          await requireActiveDomain(manager, input.domainId);
          if (input.avatarId)
            await requireActiveAvatar(manager, input.avatarId);
          const result = await manager.query(
            `
              INSERT INTO workers (
                slug, name, role, description, domain_id, avatar_id, voice_id,
                language_code, environment_id, runtime_profile_id, workstation_profile_id
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
              input.languageCode ?? "en",
              input.environmentId ?? "workspace-1122",
              input.runtimeProfileId,
              input.workstationProfileId ?? null,
            ],
          );
          const rows = extractRows<WorkerRow>(result);
          const workerRow = rows[0];
          if (!workerRow) throw new Error("Worker insert did not return a row");
          const worker = toWorker(workerRow);
          const event = await insertWorkerEvent(
            manager,
            worker.id,
            "worker.created",
            { workerId: worker.id, status: "draft" },
          );
          return Object.freeze({ worker, event });
        },
      );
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

  async isReadyForActivation(id: string): Promise<boolean> {
    const rows = (await this.dataSource.query(
      `SELECT id FROM worker_recruitments
       WHERE worker_id = $1 AND status = 'ready_to_hire'`,
      [id],
    )) as Array<{ id: string }>;
    return Boolean(rows[0]);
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
      languageCode: "language_code",
      environmentId: "environment_id",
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
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          if (input.domainId !== undefined)
            await requireActiveDomain(manager, input.domainId);
          if (input.avatarId)
            await requireActiveAvatar(manager, input.avatarId);
          const result = await manager.query(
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
        },
      );
    } catch (error) {
      translateWriteError(error, input.slug);
    }
  }

  async softDelete(
    id: string,
    expected: WorkerStatus,
    eventType?: WorkerLifecycleEventType,
  ): Promise<WorkerDeleteResult> {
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
      if (rows.length !== 1) return Object.freeze({ deleted: false });
      const event = eventType
        ? await insertWorkerEvent(manager, id, eventType, {
            workerId: id,
            from: expected,
            to: "offline",
          })
        : undefined;
      return Object.freeze({
        deleted: true,
        ...(event === undefined ? {} : { event }),
      });
    });
  }

  async transitionStatus(
    id: string,
    expected: WorkerStatus,
    target: WorkerStatus,
    eventType: WorkerLifecycleEventType,
  ): Promise<WorkerMutationResult | undefined> {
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
      const workerRow = rows[0];
      if (!workerRow) return undefined;

      const worker = toWorker(workerRow);
      const event = await insertWorkerEvent(manager, id, eventType, {
        workerId: id,
        from: expected,
        to: target,
      });
      return Object.freeze({ worker, event });
    });
  }
}
