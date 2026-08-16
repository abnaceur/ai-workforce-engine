import type { SkillService } from "@1122/skills";
import type { TaskService } from "@1122/task-core";
import type { JsonValue, Task } from "@1122/task-protocol";
import type { DomainService, WorkerService } from "@1122/worker-core";
import type { Domain, Skill, Worker } from "@1122/worker-protocol";
import type { DataSource } from "typeorm";

export interface AssignedToolView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: readonly string[];
  readonly assignedPermissions: readonly string[];
  readonly assignedAt: Date;
}

export interface MemoryView {
  readonly id: string;
  readonly taskId?: string;
  readonly class: string;
  readonly source: string;
  readonly content: string;
  readonly importance: number;
  readonly tags: readonly string[];
  readonly createdAt: Date;
}

export interface WorkstationView {
  readonly id: string;
  readonly profileId: string;
  readonly status: string;
  readonly resourceLimits: Readonly<Record<string, JsonValue>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly stoppedAt?: Date;
}

export interface MeetingView {
  readonly id: string;
  readonly provider: string;
  readonly externalMeetingId: string;
  readonly objective?: string;
  readonly status: string;
  readonly scheduledAt?: Date;
  readonly joinedAt?: Date;
  readonly leftAt?: Date;
  readonly createdAt: Date;
}

export interface ActivityView {
  readonly id: string;
  readonly sequence: string;
  readonly taskId?: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, JsonValue>>;
  readonly occurredAt: Date;
}

export interface WorkerDetailView {
  readonly worker: Worker;
  readonly domain: Domain;
  readonly tasks: readonly Task[];
  readonly skills: readonly Skill[];
  readonly tools: readonly AssignedToolView[];
  readonly memory: readonly MemoryView[];
  readonly workstations: readonly WorkstationView[];
  readonly meetings: readonly MeetingView[];
  readonly activity: readonly ActivityView[];
}

interface ToolRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: string[];
  readonly assignedPermissions: string[];
  readonly assignedAt: Date;
}

interface MemoryRow {
  readonly id: string;
  readonly taskId: string | null;
  readonly class: string;
  readonly source: string;
  readonly content: string;
  readonly importance: number;
  readonly tags: string[];
  readonly createdAt: Date;
}

interface WorkstationRow {
  readonly id: string;
  readonly profileId: string;
  readonly status: string;
  readonly resourceLimits: Record<string, JsonValue>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly stoppedAt: Date | null;
}

interface MeetingRow {
  readonly id: string;
  readonly provider: string;
  readonly externalMeetingId: string;
  readonly objective: string | null;
  readonly status: string;
  readonly scheduledAt: Date | null;
  readonly joinedAt: Date | null;
  readonly leftAt: Date | null;
  readonly createdAt: Date;
}

interface ActivityRow {
  readonly id: string;
  readonly sequence: string;
  readonly taskId: string | null;
  readonly type: string;
  readonly payload: Record<string, JsonValue>;
  readonly occurredAt: Date;
}

function optional<Key extends string, Value>(
  key: Key,
  value: Value | null,
): { readonly [Property in Key]?: Value } {
  return value === null
    ? {}
    : ({ [key]: value } as { [Property in Key]: Value });
}

export class WorkerDetailService {
  constructor(
    private readonly source: DataSource,
    private readonly workers: WorkerService,
    private readonly domains: DomainService,
    private readonly tasks: TaskService,
    private readonly skills: SkillService,
  ) {}

  async get(workerId: string): Promise<WorkerDetailView> {
    const worker = await this.workers.get(workerId);
    const [
      domain,
      tasks,
      skills,
      tools,
      memory,
      workstations,
      meetings,
      activity,
    ] = await Promise.all([
      this.domains.get(worker.domainId),
      this.tasks.list(workerId),
      this.skills.listForWorker(workerId),
      this.tools(workerId),
      this.memory(workerId),
      this.workstations(workerId),
      this.meetings(workerId),
      this.activity(workerId),
    ]);
    return Object.freeze({
      worker,
      domain,
      tasks,
      skills,
      tools,
      memory,
      workstations,
      meetings,
      activity,
    });
  }

  private async tools(workerId: string): Promise<readonly AssignedToolView[]> {
    const rows = (await this.source.query(
      `SELECT tools.id, tools.slug, tools.name, tools.description, tools.version,
              tools.permissions, worker_tools.permissions AS "assignedPermissions",
              worker_tools.assigned_at AS "assignedAt"
       FROM worker_tools
       INNER JOIN tools ON tools.id = worker_tools.tool_id
       WHERE worker_tools.worker_id = $1 AND tools.deleted_at IS NULL
       ORDER BY tools.slug, tools.version DESC
       LIMIT 100`,
      [workerId],
    )) as ToolRow[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          ...row,
          permissions: Object.freeze([...row.permissions]),
          assignedPermissions: Object.freeze([...row.assignedPermissions]),
        }),
      ),
    );
  }

  private async memory(workerId: string): Promise<readonly MemoryView[]> {
    const rows = (await this.source.query(
      `SELECT id, task_id AS "taskId", class, source, content, importance, tags,
              created_at AS "createdAt"
       FROM memory_entries
       WHERE worker_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC, id
       LIMIT 50`,
      [workerId],
    )) as MemoryRow[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          id: row.id,
          ...optional("taskId", row.taskId),
          class: row.class,
          source: row.source,
          content: row.content,
          importance: Number(row.importance),
          tags: Object.freeze([...row.tags]),
          createdAt: row.createdAt,
        }),
      ),
    );
  }

  private async workstations(
    workerId: string,
  ): Promise<readonly WorkstationView[]> {
    const rows = (await this.source.query(
      `SELECT id, profile_id AS "profileId", status,
              resource_limits AS "resourceLimits", created_at AS "createdAt",
              updated_at AS "updatedAt", stopped_at AS "stoppedAt"
       FROM workstations
       WHERE worker_id = $1 AND deleted_at IS NULL
       ORDER BY updated_at DESC, id
       LIMIT 20`,
      [workerId],
    )) as WorkstationRow[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          id: row.id,
          profileId: row.profileId,
          status: row.status,
          resourceLimits: Object.freeze({ ...row.resourceLimits }),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          ...optional("stoppedAt", row.stoppedAt),
        }),
      ),
    );
  }

  private async meetings(workerId: string): Promise<readonly MeetingView[]> {
    const rows = (await this.source.query(
      `SELECT id, provider, external_meeting_id AS "externalMeetingId",
              objective, status, scheduled_at AS "scheduledAt",
              joined_at AS "joinedAt", left_at AS "leftAt",
              created_at AS "createdAt"
       FROM meeting_sessions
       WHERE worker_id = $1
       ORDER BY COALESCE(scheduled_at, created_at) DESC, id
       LIMIT 50`,
      [workerId],
    )) as MeetingRow[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          id: row.id,
          provider: row.provider,
          externalMeetingId: row.externalMeetingId,
          ...optional("objective", row.objective),
          status: row.status,
          ...optional("scheduledAt", row.scheduledAt),
          ...optional("joinedAt", row.joinedAt),
          ...optional("leftAt", row.leftAt),
          createdAt: row.createdAt,
        }),
      ),
    );
  }

  private async activity(workerId: string): Promise<readonly ActivityView[]> {
    const rows = (await this.source.query(
      `SELECT id, sequence::text, task_id AS "taskId", type, payload,
              occurred_at AS "occurredAt"
       FROM worker_events
       WHERE worker_id = $1
       ORDER BY sequence DESC
       LIMIT 100`,
      [workerId],
    )) as ActivityRow[];
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          id: row.id,
          sequence: row.sequence,
          ...optional("taskId", row.taskId),
          type: row.type,
          payload: Object.freeze({ ...row.payload }),
          occurredAt: row.occurredAt,
        }),
      ),
    );
  }
}
