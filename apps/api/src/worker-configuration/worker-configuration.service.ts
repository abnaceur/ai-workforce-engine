import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { JsonValue } from "@1122/task-protocol";
import type { DataSource, EntityManager } from "typeorm";

export interface CreationAvatar {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly capabilities: Readonly<Record<string, JsonValue>>;
}

export interface CreationTool {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: readonly string[];
}

export interface WorkerCreationCatalog {
  readonly avatars: readonly CreationAvatar[];
  readonly tools: readonly CreationTool[];
}

interface AvatarRow {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly capabilities: Record<string, JsonValue>;
}

interface ToolRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: string[];
}

export class WorkerConfigurationService {
  constructor(private readonly source: DataSource) {}

  async catalog(): Promise<WorkerCreationCatalog> {
    const [avatars, tools] = await Promise.all([
      this.source.query(
        `SELECT avatars.id, avatars.name,
                avatar_versions.version, avatar_versions.license,
                avatar_versions.capabilities
         FROM avatars
         INNER JOIN avatar_versions
           ON avatar_versions.avatar_id = avatars.id
          AND avatar_versions.version = avatars.current_version
         WHERE avatars.deleted_at IS NULL
         ORDER BY avatars.name, avatars.id`,
      ) as Promise<AvatarRow[]>,
      this.source.query(
        `SELECT id, slug, name, description, version, permissions
         FROM tools
         WHERE deleted_at IS NULL
         ORDER BY name, slug, version DESC
         LIMIT 500`,
      ) as Promise<ToolRow[]>,
    ]);
    return Object.freeze({
      avatars: Object.freeze(
        avatars.map((avatar) =>
          Object.freeze({
            ...avatar,
            capabilities: Object.freeze({ ...avatar.capabilities }),
          }),
        ),
      ),
      tools: Object.freeze(
        tools.map((tool) =>
          Object.freeze({
            ...tool,
            permissions: Object.freeze([...tool.permissions]),
          }),
        ),
      ),
    });
  }

  async configureTool(
    workerId: string,
    toolId: string,
    permissions: readonly string[],
    operatorId: string,
  ): Promise<CreationTool> {
    try {
      return await this.source.transaction(
        "READ COMMITTED",
        async (manager) => {
          await this.requireWorker(manager, workerId);
          const rows = (await manager.query(
            `SELECT id, slug, name, description, version, permissions
         FROM tools WHERE id = $1 AND deleted_at IS NULL FOR SHARE`,
            [toolId],
          )) as ToolRow[];
          const tool = rows[0];
          if (!tool) throw new NotFoundException("Tool was not found");
          const requested = new Set(permissions);
          if (
            permissions.some(
              (permission) => !tool.permissions.includes(permission),
            )
          )
            throw new BadRequestException(
              "Assigned permissions must be declared by the tool",
            );

          await manager.query(
            `INSERT INTO worker_tools (worker_id, tool_id, permissions)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (worker_id, tool_id)
         DO UPDATE SET permissions = EXCLUDED.permissions, assigned_at = now()`,
            [workerId, toolId, JSON.stringify(permissions)],
          );
          for (const permission of tool.permissions) {
            if (requested.has(permission)) {
              await manager.query(
                `INSERT INTO permission_policies
               (scope, scope_id, permission, effect)
             VALUES ('worker', $1, $2, 'allow')
             ON CONFLICT (scope, scope_id, permission)
             DO UPDATE SET effect = 'allow'`,
                [workerId, permission],
              );
            } else {
              await manager.query(
                `DELETE FROM permission_policies
             WHERE scope = 'worker' AND scope_id = $1::text AND permission = $2
               AND NOT EXISTS (
                 SELECT 1 FROM worker_tools
                 WHERE worker_id = $1::uuid
                   AND permissions @> to_jsonb(ARRAY[$2]::text[])
               )`,
                [workerId, permission],
              );
            }
          }
          await manager.query(
            `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type,
            resource_id, result, metadata)
         VALUES ('operator', $1, $2, 'worker.tool.configure', 'tool', $3,
                 'success', $4::jsonb)`,
            [
              operatorId,
              workerId,
              toolId,
              JSON.stringify({
                tool: tool.slug,
                permissions: [...permissions].sort(),
              }),
            ],
          );
          return Object.freeze({
            ...tool,
            permissions: Object.freeze([...tool.permissions]),
          });
        },
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        await this.source.query(
          `INSERT INTO audit_logs
             (actor_type, actor_id, worker_id, action, resource_type,
              resource_id, result, metadata)
           SELECT 'operator', $1, id, 'worker.tool.configure', 'tool', $3,
                  'denied', '{"reason":"UNDECLARED_PERMISSION"}'::jsonb
           FROM workers WHERE id = $2 AND deleted_at IS NULL`,
          [operatorId, workerId, toolId],
        );
      }
      throw error;
    }
  }

  private async requireWorker(
    manager: EntityManager,
    workerId: string,
  ): Promise<void> {
    const rows = (await manager.query(
      "SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL FOR SHARE",
      [workerId],
    )) as Array<{ id: string }>;
    if (!rows[0]) throw new NotFoundException("Worker was not found");
  }
}
