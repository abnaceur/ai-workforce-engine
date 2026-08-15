import type {
  LoadedSkill,
  Skill,
  SkillDefinition,
} from "@1122/worker-protocol";
import type { DataSource, EntityManager } from "typeorm";

import { SkillAssignmentError, SkillVersionConflictError } from "./errors.js";
import type { LoadedSkillFile } from "./loader.js";

interface SkillRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly definition_path: string;
  readonly content_hash: string;
  readonly allowed_tools: string[];
  readonly definition: SkillDefinition;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface SkillRepository {
  register(file: LoadedSkillFile): Promise<LoadedSkill>;
  list(): Promise<readonly Skill[]>;
  findById(id: string): Promise<LoadedSkill | undefined>;
  listForWorker(workerId: string): Promise<readonly Skill[]>;
  assign(workerId: string, skillId: string): Promise<void>;
  unassign(workerId: string, skillId: string): Promise<boolean>;
}

const SELECT_SKILL = `
  id, slug, name, description, version, definition_path, content_hash,
  allowed_tools, definition, created_at, updated_at
`;
const SELECT_QUALIFIED_SKILL = `
  skills.id, skills.slug, skills.name, skills.description, skills.version,
  skills.definition_path, skills.content_hash, skills.allowed_tools,
  skills.definition, skills.created_at, skills.updated_at
`;

function frozenStrings(values: readonly string[]): readonly string[] {
  return Object.freeze([...values]);
}

function frozenDefinition(definition: SkillDefinition): SkillDefinition {
  return Object.freeze({
    ...definition,
    inputs: frozenStrings(definition.inputs),
    outputs: frozenStrings(definition.outputs),
    constraints: frozenStrings(definition.constraints),
    allowedTools: frozenStrings(definition.allowedTools),
    validation: frozenStrings(definition.validation),
    failureHandling: frozenStrings(definition.failureHandling),
  });
}

function toSkill(row: SkillRow): Skill {
  return Object.freeze({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    version: row.version,
    definitionPath: row.definition_path,
    contentHash: row.content_hash,
    allowedTools: frozenStrings(row.allowed_tools),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toLoadedSkill(row: SkillRow): LoadedSkill {
  return Object.freeze({
    ...toSkill(row),
    definition: frozenDefinition(row.definition),
  });
}

function extractRows<Row>(result: unknown): Row[] {
  if (!Array.isArray(result))
    throw new Error("Database mutation returned an unexpected result");
  if (Array.isArray(result[0]) && typeof result[1] === "number")
    return result[0] as Row[];
  return result as Row[];
}

async function requireAssignmentReferences(
  manager: EntityManager,
  workerId: string,
  skillId: string,
): Promise<void> {
  const rows = (await manager.query(
    `
      SELECT workers.id AS worker_id, skills.id AS skill_id
      FROM workers
      CROSS JOIN skills
      WHERE workers.id = $1 AND workers.deleted_at IS NULL
        AND skills.id = $2 AND skills.deleted_at IS NULL
      FOR SHARE OF workers, skills
    `,
    [workerId, skillId],
  )) as Array<{ worker_id: string; skill_id: string }>;
  if (!rows[0]) throw new SkillAssignmentError();
}

export class PostgresSkillRepository implements SkillRepository {
  constructor(private readonly dataSource: DataSource) {}

  async register(file: LoadedSkillFile): Promise<LoadedSkill> {
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      const { definition } = file;
      await manager.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        definition.slug,
      ]);
      const existing = (await manager.query(
        `
          SELECT ${SELECT_SKILL}
          FROM skills
          WHERE slug = $1 AND version = $2 AND deleted_at IS NULL
        `,
        [definition.slug, definition.version],
      )) as SkillRow[];
      if (existing[0]) {
        if (existing[0].content_hash !== file.contentHash)
          throw new SkillVersionConflictError(
            definition.slug,
            definition.version,
          );
        return toLoadedSkill(existing[0]);
      }

      const latest = (await manager.query(
        `
          SELECT max(version)::integer AS version
          FROM skills WHERE slug = $1 AND deleted_at IS NULL
        `,
        [definition.slug],
      )) as Array<{ version: number | null }>;
      if (
        latest[0]?.version !== null &&
        latest[0]?.version !== undefined &&
        definition.version <= latest[0].version
      )
        throw new SkillVersionConflictError(
          definition.slug,
          definition.version,
        );

      const result = await manager.query(
        `
          INSERT INTO skills (
            slug, name, description, version, definition_path, allowed_tools,
            content_hash, definition
          )
          VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb)
          RETURNING ${SELECT_SKILL}
        `,
        [
          definition.slug,
          definition.name,
          definition.description,
          definition.version,
          file.definitionPath,
          JSON.stringify(definition.allowedTools),
          file.contentHash,
          JSON.stringify(definition),
        ],
      );
      const row = extractRows<SkillRow>(result)[0];
      if (!row) throw new Error("Skill insert did not return a row");
      return toLoadedSkill(row);
    });
  }

  async list(): Promise<readonly Skill[]> {
    const rows = (await this.dataSource.query(`
      SELECT ${SELECT_SKILL}
      FROM skills
      WHERE deleted_at IS NULL
      ORDER BY slug ASC, version DESC
    `)) as SkillRow[];
    return Object.freeze(rows.map(toSkill));
  }

  async findById(id: string): Promise<LoadedSkill | undefined> {
    const rows = (await this.dataSource.query(
      `
        SELECT ${SELECT_SKILL}
        FROM skills
        WHERE id = $1 AND deleted_at IS NULL
      `,
      [id],
    )) as SkillRow[];
    return rows[0] ? toLoadedSkill(rows[0]) : undefined;
  }

  async listForWorker(workerId: string): Promise<readonly Skill[]> {
    const workers = (await this.dataSource.query(
      "SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL",
      [workerId],
    )) as Array<{ id: string }>;
    if (!workers[0]) throw new SkillAssignmentError();
    const rows = (await this.dataSource.query(
      `
        SELECT ${SELECT_QUALIFIED_SKILL}
        FROM skills
        INNER JOIN worker_skills ON worker_skills.skill_id = skills.id
        WHERE worker_skills.worker_id = $1 AND skills.deleted_at IS NULL
        ORDER BY skills.slug ASC, skills.version DESC
      `,
      [workerId],
    )) as SkillRow[];
    return Object.freeze(rows.map(toSkill));
  }

  async assign(workerId: string, skillId: string): Promise<void> {
    await this.dataSource.transaction("READ COMMITTED", async (manager) => {
      await requireAssignmentReferences(manager, workerId, skillId);
      await manager.query(
        `
          INSERT INTO worker_skills (worker_id, skill_id)
          VALUES ($1, $2)
          ON CONFLICT (worker_id, skill_id) DO NOTHING
        `,
        [workerId, skillId],
      );
    });
  }

  async unassign(workerId: string, skillId: string): Promise<boolean> {
    return this.dataSource.transaction("READ COMMITTED", async (manager) => {
      await requireAssignmentReferences(manager, workerId, skillId);
      const result = await manager.query(
        `
          DELETE FROM worker_skills
          WHERE worker_id = $1 AND skill_id = $2
          RETURNING worker_id
        `,
        [workerId, skillId],
      );
      return extractRows<{ worker_id: string }>(result).length === 1;
    });
  }
}
