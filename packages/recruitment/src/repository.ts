import type { DataSource, EntityManager } from "typeorm";

import type {
  ReadinessCheck,
  ReadinessCheckName,
  ReadinessFacts,
  Recruitment,
  RecruitmentStatus,
  StartRecruitmentInput,
} from "./contracts.js";
import {
  RecruitmentNotFoundError,
  RecruitmentStateError,
  RecruitmentValidationError,
} from "./errors.js";

interface RecruitmentRow {
  readonly id: string;
  readonly worker_id: string;
  readonly job_description: string;
  readonly template_id: string | null;
  readonly worker_profile_id: string | null;
  readonly status: RecruitmentStatus;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly hired_at: Date | null;
}

interface CheckRow {
  readonly id: string;
  readonly name: ReadinessCheckName;
  readonly status: "passed" | "failed";
  readonly message: string;
  readonly checked_at: Date;
}

interface CandidateRow {
  readonly name: string;
  readonly role: string;
  readonly avatar_id: string | null;
  readonly runtime_profile_id: string;
  readonly workstation_profile_id: string | null;
  readonly domain_active: boolean;
  readonly avatar_available: boolean;
  readonly skill_count: string;
}

interface ToolPermissionRow {
  readonly declared: string[];
  readonly assigned: string[];
}

function recruitment(
  row: RecruitmentRow,
  checks: readonly CheckRow[],
): Recruitment {
  return Object.freeze({
    id: row.id,
    workerId: row.worker_id,
    jobDescription: row.job_description,
    ...(row.template_id ? { templateId: row.template_id } : {}),
    ...(row.worker_profile_id
      ? { workerProfileId: row.worker_profile_id }
      : {}),
    status: row.status,
    checks: Object.freeze(
      checks.map((check) =>
        Object.freeze({
          id: check.id,
          name: check.name,
          status: check.status,
          message: check.message,
          checkedAt: check.checked_at,
        }),
      ),
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.hired_at ? { hiredAt: row.hired_at } : {}),
  });
}

async function load(
  manager: DataSource | EntityManager,
  workerId: string,
): Promise<Recruitment | undefined> {
  const rows = (await manager.query(
    `SELECT id, worker_id, job_description, template_id, worker_profile_id,
            status, created_at, updated_at, hired_at
     FROM worker_recruitments WHERE worker_id = $1`,
    [workerId],
  )) as RecruitmentRow[];
  const row = rows[0];
  if (!row) return undefined;
  const checks = (await manager.query(
    `SELECT id, name, status, message, checked_at
     FROM worker_readiness_checks WHERE recruitment_id = $1
     ORDER BY name`,
    [row.id],
  )) as CheckRow[];
  return recruitment(row, checks);
}

export class PostgresRecruitmentRepository {
  constructor(private readonly source: DataSource) {}

  async start(
    workerId: string,
    input: StartRecruitmentInput,
  ): Promise<Recruitment> {
    const job = input.jobDescription.trim();
    if (!job || job.length > 20_000)
      throw new RecruitmentValidationError("Job definition is invalid");
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const workers = (await manager.query(
        `SELECT id FROM workers
         WHERE id = $1 AND deleted_at IS NULL AND status = 'draft' FOR SHARE`,
        [workerId],
      )) as Array<{ id: string }>;
      if (!workers[0])
        throw new RecruitmentStateError("Only a draft worker can be recruited");
      const existing = (await manager.query(
        `SELECT status FROM worker_recruitments
         WHERE worker_id = $1 FOR UPDATE`,
        [workerId],
      )) as Array<{ status: RecruitmentStatus }>;
      if (
        existing[0] &&
        !["draft", "readiness_failed"].includes(existing[0].status)
      )
        throw new RecruitmentStateError(
          "A ready or hired recruitment cannot be restarted",
        );
      await manager.query(
        `INSERT INTO worker_recruitments
           (worker_id, job_description, template_id, worker_profile_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (worker_id) DO UPDATE
           SET job_description = EXCLUDED.job_description,
               template_id = EXCLUDED.template_id,
               worker_profile_id = EXCLUDED.worker_profile_id,
               status = 'draft'`,
        [
          workerId,
          job,
          input.templateId ?? null,
          input.workerProfileId ?? null,
        ],
      );
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type, result, metadata)
         VALUES ('operator', $1, $2, 'recruitment.start', 'worker', 'success',
                 '{}'::jsonb)`,
        [input.operatorId, workerId],
      );
      const value = await load(manager, workerId);
      if (!value) throw new RecruitmentStateError();
      return value;
    });
  }

  async get(workerId: string): Promise<Recruitment> {
    const value = await load(this.source, workerId);
    if (!value) throw new RecruitmentNotFoundError();
    return value;
  }

  async facts(
    workerId: string,
    runtimeProfileIds: readonly string[],
  ): Promise<ReadinessFacts> {
    const recruitment = await this.get(workerId);
    if (recruitment.status === "hired") throw new RecruitmentStateError();
    const candidates = (await this.source.query(
      `SELECT workers.name, workers.role, workers.avatar_id,
              workers.runtime_profile_id, workers.workstation_profile_id,
              EXISTS (
                SELECT 1 FROM domains
                WHERE id = workers.domain_id AND deleted_at IS NULL
              ) AS domain_active,
              workers.avatar_id IS NULL OR EXISTS (
                SELECT 1 FROM avatars
                WHERE id = workers.avatar_id AND deleted_at IS NULL
              ) AS avatar_available,
              (SELECT count(*)::text FROM worker_skills
               WHERE worker_id = workers.id) AS skill_count
       FROM workers
       WHERE workers.id = $1 AND workers.deleted_at IS NULL
         AND workers.status = 'draft'`,
      [workerId],
    )) as CandidateRow[];
    const candidate = candidates[0];
    if (!candidate)
      throw new RecruitmentStateError(
        "Recruitment candidate must remain draft",
      );
    const tools = (await this.source.query(
      `SELECT tools.permissions AS declared,
              worker_tools.permissions AS assigned
       FROM worker_tools
       INNER JOIN tools ON tools.id = worker_tools.tool_id
       WHERE worker_tools.worker_id = $1 AND tools.deleted_at IS NULL`,
      [workerId],
    )) as ToolPermissionRow[];
    const policies = (await this.source.query(
      `SELECT scope, permission, effect FROM permission_policies
       WHERE (scope = 'platform' AND scope_id IS NULL)
          OR (scope = 'worker' AND scope_id = $1::text)`,
      [workerId],
    )) as Array<{
      scope: "platform" | "worker";
      permission: string;
      effect: "allow" | "deny";
    }>;
    const allows = (scope: "platform" | "worker", permission: string) =>
      policies.some(
        (policy) =>
          policy.scope === scope &&
          policy.permission === permission &&
          policy.effect === "allow",
      );
    const permissionsValid =
      tools.length > 0 &&
      tools.every(
        (tool) =>
          tool.assigned.length > 0 &&
          tool.assigned.every(
            (permission) =>
              tool.declared.includes(permission) &&
              allows("platform", permission) &&
              allows("worker", permission),
          ),
      );
    const workstations = candidate.workstation_profile_id
      ? ((await this.source.query(
          `SELECT id FROM workstations
           WHERE worker_id = $1 AND profile_id = $2
             AND status IN ('ready', 'running') AND deleted_at IS NULL
           LIMIT 1`,
          [workerId, candidate.workstation_profile_id],
        )) as Array<{ id: string }>)
      : [];
    return Object.freeze({
      identityValid: Boolean(
        candidate.name.trim() &&
        candidate.role.trim() &&
        recruitment.jobDescription.trim(),
      ),
      domainActive: candidate.domain_active,
      avatarAvailable: candidate.avatar_available,
      runtimeConfigured: runtimeProfileIds.includes(
        candidate.runtime_profile_id,
      ),
      skillCount: Number(candidate.skill_count),
      toolCount: tools.length,
      permissionsValid,
      workstationReady: workstations.length > 0,
    });
  }

  async saveChecks(
    workerId: string,
    checks: readonly ReadinessCheck[],
    operatorId: string,
  ): Promise<Recruitment> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const rows = (await manager.query(
        `SELECT id FROM worker_recruitments
         WHERE worker_id = $1 AND status <> 'hired' FOR UPDATE`,
        [workerId],
      )) as Array<{ id: string }>;
      const row = rows[0];
      if (!row) throw new RecruitmentNotFoundError();
      await manager.query(
        "DELETE FROM worker_readiness_checks WHERE recruitment_id = $1",
        [row.id],
      );
      for (const check of checks)
        await manager.query(
          `INSERT INTO worker_readiness_checks
             (recruitment_id, name, status, message)
           VALUES ($1, $2, $3, $4)`,
          [row.id, check.name, check.status, check.message],
        );
      const failed = checks
        .filter(({ status }) => status === "failed")
        .map(({ name }) => name);
      await manager.query(
        `UPDATE worker_recruitments SET status = $2
         WHERE id = $1`,
        [row.id, failed.length === 0 ? "ready_to_hire" : "readiness_failed"],
      );
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type, result, metadata)
         VALUES ('operator', $1, $2, 'recruitment.readiness', 'worker', $3,
                 $4::jsonb)`,
        [
          operatorId,
          workerId,
          failed.length === 0 ? "success" : "failure",
          JSON.stringify({ failedChecks: failed }),
        ],
      );
      const value = await load(manager, workerId);
      if (!value) throw new RecruitmentNotFoundError();
      return value;
    });
  }

  async markHired(workerId: string, operatorId: string): Promise<Recruitment> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      const rows = (await manager.query(
        `UPDATE worker_recruitments
         SET status = 'hired', hired_at = now()
         WHERE worker_id = $1 AND status = 'ready_to_hire'
         RETURNING id`,
        [workerId],
      )) as Array<{ id: string }>;
      if (!rows[0]) throw new RecruitmentStateError();
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type, result, metadata)
         VALUES ('operator', $1, $2, 'recruitment.hire', 'worker', 'success',
                 '{}'::jsonb)`,
        [operatorId, workerId],
      );
      const value = await load(manager, workerId);
      if (!value) throw new RecruitmentNotFoundError();
      return value;
    });
  }
}
