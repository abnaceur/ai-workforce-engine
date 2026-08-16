import type {
  CreateDomainInput,
  Domain,
  DomainVersion,
  DomainTarget,
  UpdateDomainInput,
} from "@1122/worker-protocol";
import type { DataSource, EntityManager } from "typeorm";

import {
  DomainInUseError,
  DomainVersionConflictError,
  DuplicateDomainSlugError,
} from "./errors.js";

interface DomainRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly objectives: string[];
  readonly constraints: string[];
  readonly policies: string[];
  readonly responsibilities: string[];
  readonly targets: DomainTarget[];
  readonly default_skill_ids: string[];
  readonly default_tool_ids: string[];
  readonly version: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

interface DomainVersionRow extends DomainRow {
  readonly domain_id: string;
}

export interface DomainRepository {
  create(input: CreateDomainInput): Promise<Domain>;
  list(): Promise<readonly Domain[]>;
  findById(id: string): Promise<Domain | undefined>;
  update(id: string, input: UpdateDomainInput): Promise<Domain | undefined>;
  listVersions(id: string): Promise<readonly DomainVersion[] | undefined>;
  softDelete(id: string): Promise<boolean>;
}

const RETURNING_DOMAIN = `
  id, slug, name, description, objectives, constraints, policies,
  responsibilities, targets, default_skill_ids, default_tool_ids, version,
  created_at, updated_at
`;

function frozenStrings(values: readonly string[]): readonly string[] {
  return Object.freeze([...values]);
}

function frozenTargets(
  values: readonly DomainTarget[],
): readonly DomainTarget[] {
  return Object.freeze(values.map((target) => Object.freeze({ ...target })));
}

function toDomain(row: DomainRow): Domain {
  return Object.freeze({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    objectives: frozenStrings(row.objectives),
    constraints: frozenStrings(row.constraints),
    policies: frozenStrings(row.policies),
    responsibilities: frozenStrings(row.responsibilities),
    targets: frozenTargets(row.targets),
    defaultSkillIds: frozenStrings(row.default_skill_ids),
    defaultToolIds: frozenStrings(row.default_tool_ids),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toDomainVersion(row: DomainVersionRow): DomainVersion {
  return Object.freeze({
    id: row.id,
    domainId: row.domain_id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    objectives: frozenStrings(row.objectives),
    constraints: frozenStrings(row.constraints),
    policies: frozenStrings(row.policies),
    responsibilities: frozenStrings(row.responsibilities),
    targets: frozenTargets(row.targets),
    defaultSkillIds: frozenStrings(row.default_skill_ids),
    defaultToolIds: frozenStrings(row.default_tool_ids),
    version: row.version,
    createdAt: row.created_at,
  });
}

function errorDetails(error: unknown): {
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

function translateWriteError(error: unknown, slug: string): never {
  const details = errorDetails(error);
  if (
    details.code === "23505" &&
    details.constraint === "domains_active_slug_uq"
  )
    throw new DuplicateDomainSlugError(slug);
  throw error;
}

async function insertVersion(
  manager: EntityManager,
  domain: DomainRow,
): Promise<void> {
  await manager.query(
    `
      INSERT INTO domain_versions (
        domain_id, version, slug, name, description, objectives, constraints,
        policies, responsibilities, targets, default_skill_ids,
        default_tool_ids
      )
      VALUES (
        $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb,
        $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb
      )
    `,
    [
      domain.id,
      domain.version,
      domain.slug,
      domain.name,
      domain.description,
      JSON.stringify(domain.objectives),
      JSON.stringify(domain.constraints),
      JSON.stringify(domain.policies),
      JSON.stringify(domain.responsibilities),
      JSON.stringify(domain.targets),
      JSON.stringify(domain.default_skill_ids),
      JSON.stringify(domain.default_tool_ids),
    ],
  );
}

export class PostgresDomainRepository implements DomainRepository {
  constructor(private readonly dataSource: DataSource) {}

  async create(input: CreateDomainInput): Promise<Domain> {
    try {
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          const result = await manager.query(
            `
              INSERT INTO domains (
                slug, name, description, objectives, constraints, policies,
                responsibilities, targets, default_skill_ids, default_tool_ids
              )
              VALUES (
                $1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb,
                $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb
              )
              RETURNING ${RETURNING_DOMAIN}
            `,
            [
              input.slug,
              input.name,
              input.description,
              JSON.stringify(input.objectives ?? []),
              JSON.stringify(input.constraints ?? []),
              JSON.stringify(input.policies ?? []),
              JSON.stringify(input.responsibilities ?? []),
              JSON.stringify(input.targets ?? []),
              JSON.stringify(input.defaultSkillIds ?? []),
              JSON.stringify(input.defaultToolIds ?? []),
            ],
          );
          const rows = extractRows<DomainRow>(result);
          const row = rows[0];
          if (!row) throw new Error("Domain insert did not return a row");
          await insertVersion(manager, row);
          return toDomain(row);
        },
      );
    } catch (error) {
      translateWriteError(error, input.slug);
    }
  }

  async list(): Promise<readonly Domain[]> {
    const rows = (await this.dataSource.query(`
      SELECT ${RETURNING_DOMAIN}
      FROM domains
      WHERE deleted_at IS NULL
      ORDER BY created_at ASC, id ASC
    `)) as DomainRow[];
    return Object.freeze(rows.map(toDomain));
  }

  async findById(id: string): Promise<Domain | undefined> {
    const rows = (await this.dataSource.query(
      `
        SELECT ${RETURNING_DOMAIN}
        FROM domains
        WHERE id = $1 AND deleted_at IS NULL
      `,
      [id],
    )) as DomainRow[];
    return rows[0] ? toDomain(rows[0]) : undefined;
  }

  async update(
    id: string,
    input: UpdateDomainInput,
  ): Promise<Domain | undefined> {
    try {
      return await this.dataSource.transaction(
        "READ COMMITTED",
        async (manager) => {
          const currentRows = (await manager.query(
            `
              SELECT ${RETURNING_DOMAIN}
              FROM domains
              WHERE id = $1 AND deleted_at IS NULL
              FOR UPDATE
            `,
            [id],
          )) as DomainRow[];
          const current = currentRows[0];
          if (!current) return undefined;
          if (current.version !== input.expectedVersion)
            throw new DomainVersionConflictError(
              input.expectedVersion,
              current.version,
            );

          const result = await manager.query(
            `
              UPDATE domains
              SET
                slug = $2,
                name = $3,
                description = $4,
                objectives = $5::jsonb,
                constraints = $6::jsonb,
                policies = $7::jsonb,
                responsibilities = $8::jsonb,
                targets = $9::jsonb,
                default_skill_ids = $10::jsonb,
                default_tool_ids = $11::jsonb,
                version = version + 1
              WHERE id = $1 AND deleted_at IS NULL
              RETURNING ${RETURNING_DOMAIN}
            `,
            [
              id,
              input.slug ?? current.slug,
              input.name ?? current.name,
              input.description ?? current.description,
              JSON.stringify(input.objectives ?? current.objectives),
              JSON.stringify(input.constraints ?? current.constraints),
              JSON.stringify(input.policies ?? current.policies),
              JSON.stringify(
                input.responsibilities ?? current.responsibilities,
              ),
              JSON.stringify(input.targets ?? current.targets),
              JSON.stringify(
                input.defaultSkillIds ?? current.default_skill_ids,
              ),
              JSON.stringify(input.defaultToolIds ?? current.default_tool_ids),
            ],
          );
          const rows = extractRows<DomainRow>(result);
          const updated = rows[0];
          if (!updated) return undefined;
          await insertVersion(manager, updated);
          return toDomain(updated);
        },
      );
    } catch (error) {
      translateWriteError(error, input.slug ?? "requested");
    }
  }

  async listVersions(
    id: string,
  ): Promise<readonly DomainVersion[] | undefined> {
    const domainRows = (await this.dataSource.query(
      "SELECT id FROM domains WHERE id = $1",
      [id],
    )) as Array<{ id: string }>;
    if (!domainRows[0]) return undefined;
    const rows = (await this.dataSource.query(
      `
        SELECT
          id, domain_id, slug, name, description, objectives, constraints,
          policies, responsibilities, targets, default_skill_ids,
          default_tool_ids, version, created_at, created_at AS updated_at
        FROM domain_versions
        WHERE domain_id = $1
        ORDER BY version ASC
      `,
      [id],
    )) as DomainVersionRow[];
    return Object.freeze(rows.map(toDomainVersion));
  }

  async softDelete(id: string): Promise<boolean> {
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const domains = (await manager.query(
        `
          SELECT id FROM domains
          WHERE id = $1 AND deleted_at IS NULL
          FOR UPDATE
        `,
        [id],
      )) as Array<{ id: string }>;
      if (!domains[0]) return false;

      const workers = (await manager.query(
        `
          SELECT id FROM workers
          WHERE domain_id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [id],
      )) as Array<{ id: string }>;
      if (workers[0]) throw new DomainInUseError(id);

      const result = await manager.query(
        `
          UPDATE domains SET deleted_at = now()
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING id
        `,
        [id],
      );
      return extractRows<{ id: string }>(result).length === 1;
    });
  }
}
