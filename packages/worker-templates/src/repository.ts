import type { DataSource, EntityManager } from "typeorm";

import type {
  CreateWorkerTemplateInput,
  UpdateWorkerTemplateInput,
  WorkerTemplate,
  WorkerTemplateVersion,
} from "./contracts.js";
import { WorkerTemplateError } from "./errors.js";

interface Row {
  readonly id: string;
  readonly template_id?: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly role: string;
  readonly domain_id: string;
  readonly avatar_id: string | null;
  readonly voice_id: string | null;
  readonly runtime_profile_id: string;
  readonly workstation_profile_id: string | null;
  readonly default_skill_ids: string[];
  readonly default_tools: Array<{ toolId: string; permissions: string[] }>;
  readonly version: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const COLUMNS = `id, slug, name, description, role, domain_id, avatar_id,
  voice_id, runtime_profile_id, workstation_profile_id, default_skill_ids,
  default_tools, version, created_at, updated_at`;

function mutationRows<T>(result: unknown): T[] {
  if (!Array.isArray(result))
    throw new Error("Worker template mutation returned invalid data");
  return (
    Array.isArray(result[0]) && typeof result[1] === "number"
      ? result[0]
      : result
  ) as T[];
}

function value(row: Row): WorkerTemplate {
  return Object.freeze({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    role: row.role,
    domainId: row.domain_id,
    ...(row.avatar_id ? { avatarId: row.avatar_id } : {}),
    ...(row.voice_id ? { voiceId: row.voice_id } : {}),
    runtimeProfileId: row.runtime_profile_id,
    ...(row.workstation_profile_id
      ? { workstationProfileId: row.workstation_profile_id }
      : {}),
    defaultSkillIds: Object.freeze([...row.default_skill_ids]),
    defaultTools: Object.freeze(
      row.default_tools.map((tool) =>
        Object.freeze({
          toolId: tool.toolId,
          permissions: Object.freeze([...tool.permissions]),
        }),
      ),
    ),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function databaseCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as {
    code?: string;
    driverError?: { code?: string };
  };
  return candidate.driverError?.code ?? candidate.code;
}

async function validateReferences(
  manager: EntityManager,
  input: CreateWorkerTemplateInput,
): Promise<void> {
  const domain = (await manager.query(
    "SELECT id FROM domains WHERE id = $1 AND deleted_at IS NULL",
    [input.domainId],
  )) as Array<{ id: string }>;
  const avatar = input.avatarId
    ? ((await manager.query(
        "SELECT id FROM avatars WHERE id = $1 AND deleted_at IS NULL",
        [input.avatarId],
      )) as Array<{ id: string }>)
    : [{ id: "optional" }];
  const skills = input.defaultSkillIds.length
    ? ((await manager.query(
        "SELECT id FROM skills WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL",
        [input.defaultSkillIds],
      )) as Array<{ id: string }>)
    : [];
  const toolIds = input.defaultTools.map(({ toolId }) => toolId);
  const tools = toolIds.length
    ? ((await manager.query(
        `SELECT id, permissions FROM tools
         WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [toolIds],
      )) as Array<{ id: string; permissions: string[] }>)
    : [];
  const toolPermissionsValid = input.defaultTools.every((item) => {
    const tool = tools.find(({ id }) => id === item.toolId);
    return (
      tool &&
      item.permissions.length > 0 &&
      item.permissions.every((permission) =>
        tool.permissions.includes(permission),
      )
    );
  });
  if (
    !domain[0] ||
    !avatar[0] ||
    skills.length !== new Set(input.defaultSkillIds).size ||
    tools.length !== toolIds.length ||
    new Set(toolIds).size !== toolIds.length ||
    !toolPermissionsValid
  )
    throw new WorkerTemplateError(
      "WORKER_TEMPLATE_REFERENCE_INVALID",
      "Worker template references unavailable or unauthorized defaults",
    );
}

async function snapshot(manager: EntityManager, row: Row): Promise<void> {
  await manager.query(
    `INSERT INTO worker_template_versions
       (template_id, version, slug, name, description, role, domain_id,
        avatar_id, voice_id, runtime_profile_id, workstation_profile_id,
        default_skill_ids, default_tools)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb)`,
    [
      row.id,
      row.version,
      row.slug,
      row.name,
      row.description,
      row.role,
      row.domain_id,
      row.avatar_id,
      row.voice_id,
      row.runtime_profile_id,
      row.workstation_profile_id,
      JSON.stringify(row.default_skill_ids),
      JSON.stringify(row.default_tools),
    ],
  );
}

export class PostgresWorkerTemplateRepository {
  constructor(private readonly source: DataSource) {}

  async create(input: CreateWorkerTemplateInput): Promise<WorkerTemplate> {
    try {
      return await this.source.transaction(
        "READ COMMITTED",
        async (manager) => {
          await validateReferences(manager, input);
          const rows = mutationRows<Row>(
            await manager.query(
              `INSERT INTO worker_templates
             (slug,name,description,role,domain_id,avatar_id,voice_id,
              runtime_profile_id,workstation_profile_id,default_skill_ids,
              default_tools)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb)
           RETURNING ${COLUMNS}`,
              [
                input.slug,
                input.name,
                input.description,
                input.role,
                input.domainId,
                input.avatarId ?? null,
                input.voiceId ?? null,
                input.runtimeProfileId,
                input.workstationProfileId ?? null,
                JSON.stringify(input.defaultSkillIds),
                JSON.stringify(input.defaultTools),
              ],
            ),
          );
          const row = rows[0];
          if (!row) throw new Error("Worker template insert returned no row");
          await snapshot(manager, row);
          return value(row);
        },
      );
    } catch (error) {
      if (databaseCode(error) === "23505")
        throw new WorkerTemplateError(
          "WORKER_TEMPLATE_DUPLICATE",
          "Worker template slug is already in use",
        );
      throw error;
    }
  }

  async list(): Promise<readonly WorkerTemplate[]> {
    const rows = (await this.source.query(
      `SELECT ${COLUMNS} FROM worker_templates
       WHERE deleted_at IS NULL ORDER BY name, id`,
    )) as Row[];
    return Object.freeze(rows.map(value));
  }

  async get(id: string): Promise<WorkerTemplate | undefined> {
    const rows = (await this.source.query(
      `SELECT ${COLUMNS} FROM worker_templates
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    )) as Row[];
    return rows[0] ? value(rows[0]) : undefined;
  }

  async update(
    id: string,
    input: UpdateWorkerTemplateInput,
  ): Promise<WorkerTemplate | undefined> {
    try {
      return await this.source.transaction(
        "READ COMMITTED",
        async (manager) => {
          const rows = (await manager.query(
            `SELECT ${COLUMNS} FROM worker_templates
           WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [id],
          )) as Row[];
          const current = rows[0];
          if (!current) return undefined;
          if (current.version !== input.expectedVersion)
            throw new WorkerTemplateError(
              "WORKER_TEMPLATE_VERSION_CONFLICT",
              "Worker template version is stale",
            );
          const merged: CreateWorkerTemplateInput = {
            slug: input.slug ?? current.slug,
            name: input.name ?? current.name,
            description: input.description ?? current.description,
            role: input.role ?? current.role,
            domainId: input.domainId ?? current.domain_id,
            ...(input.avatarId !== undefined
              ? { avatarId: input.avatarId }
              : current.avatar_id
                ? { avatarId: current.avatar_id }
                : {}),
            ...(input.voiceId !== undefined
              ? { voiceId: input.voiceId }
              : current.voice_id
                ? { voiceId: current.voice_id }
                : {}),
            runtimeProfileId:
              input.runtimeProfileId ?? current.runtime_profile_id,
            ...(input.workstationProfileId !== undefined
              ? { workstationProfileId: input.workstationProfileId }
              : current.workstation_profile_id
                ? { workstationProfileId: current.workstation_profile_id }
                : {}),
            defaultSkillIds: input.defaultSkillIds ?? current.default_skill_ids,
            defaultTools: input.defaultTools ?? current.default_tools,
          };
          await validateReferences(manager, merged);
          const updated = mutationRows<Row>(
            await manager.query(
              `UPDATE worker_templates SET slug=$2,name=$3,description=$4,role=$5,
             domain_id=$6,avatar_id=$7,voice_id=$8,runtime_profile_id=$9,
             workstation_profile_id=$10,default_skill_ids=$11::jsonb,
             default_tools=$12::jsonb,version=version+1
           WHERE id=$1 RETURNING ${COLUMNS}`,
              [
                id,
                merged.slug,
                merged.name,
                merged.description,
                merged.role,
                merged.domainId,
                merged.avatarId ?? null,
                merged.voiceId ?? null,
                merged.runtimeProfileId,
                merged.workstationProfileId ?? null,
                JSON.stringify(merged.defaultSkillIds),
                JSON.stringify(merged.defaultTools),
              ],
            ),
          );
          const row = updated[0];
          if (!row) return undefined;
          if (!row.id)
            throw new Error("Worker template update returned an invalid row");
          await snapshot(manager, row);
          return value(row);
        },
      );
    } catch (error) {
      if (databaseCode(error) === "23505")
        throw new WorkerTemplateError(
          "WORKER_TEMPLATE_DUPLICATE",
          "Worker template slug is already in use",
        );
      throw error;
    }
  }

  async versions(
    id: string,
  ): Promise<readonly WorkerTemplateVersion[] | undefined> {
    const exists = (await this.source.query(
      "SELECT id FROM worker_templates WHERE id = $1",
      [id],
    )) as Array<{ id: string }>;
    if (!exists[0]) return undefined;
    const rows = (await this.source.query(
      `SELECT id, template_id, slug, name, description, role, domain_id,
              avatar_id, voice_id, runtime_profile_id, workstation_profile_id,
              default_skill_ids, default_tools, version, created_at,
              created_at AS updated_at
       FROM worker_template_versions WHERE template_id=$1 ORDER BY version`,
      [id],
    )) as Row[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({ ...value(row), templateId: row.template_id as string }),
      ),
    );
  }

  async remove(id: string): Promise<boolean> {
    const rows = mutationRows<{ id: string }>(
      await this.source.query(
        `UPDATE worker_templates SET deleted_at=now()
         WHERE id=$1 AND deleted_at IS NULL RETURNING id`,
        [id],
      ),
    );
    return Boolean(rows[0]);
  }
}
