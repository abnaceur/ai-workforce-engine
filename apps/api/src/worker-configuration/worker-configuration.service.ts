import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { JsonValue } from "@1122/task-protocol";
import { generateKeyPairSync } from "node:crypto";
import type { DataSource, EntityManager } from "typeorm";

export interface CreationAvatar {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly capabilities: Readonly<Record<string, JsonValue>>;
  readonly thumbnail?: string;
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

export interface WorkerRemoteServerView {
  readonly configured: boolean;
  readonly publicKey?: string;
  readonly host?: string;
  readonly username?: string;
  readonly reportPath?: string;
  readonly updatedAt?: Date;
}

export interface WorkerRemoteServerInput {
  readonly host: string;
  readonly username: string;
  readonly reportPath: string;
}

interface AvatarRow {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly capabilities: Record<string, JsonValue>;
  readonly thumbnail: string | null;
}

interface ToolRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: string[];
}

interface RemoteServerRow {
  readonly host: string | null;
  readonly username: string | null;
  readonly reportPath: string | null;
  readonly publicKey: string;
  readonly updatedAt: Date;
}

interface SshIdentity {
  readonly publicKey: string;
  readonly privateKeyPem: string;
}

function mutationRows<Row>(value: unknown): Row[] {
  if (!Array.isArray(value))
    throw new Error("Remote server mutation returned invalid data");
  return (
    Array.isArray(value[0]) && typeof value[1] === "number" ? value[0] : value
  ) as Row[];
}

function sshField(value: Buffer): Buffer {
  const length = Buffer.allocUnsafe(4);
  length.writeUInt32BE(value.length);
  return Buffer.concat([length, value]);
}

export function createWorkerSshIdentity(workerId: string): SshIdentity {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const jwk = publicKey.export({ format: "jwk" });
  if (!jwk.x) throw new Error("Generated SSH public key is unavailable");
  const algorithm = Buffer.from("ssh-ed25519", "ascii");
  const keyBytes = Buffer.from(jwk.x, "base64url");
  const authorizedKey = Buffer.concat([
    sshField(algorithm),
    sshField(keyBytes),
  ]).toString("base64");
  return Object.freeze({
    publicKey: `ssh-ed25519 ${authorizedKey} 1122-worker-${workerId}`,
    privateKeyPem: privateKey.export({
      format: "pem",
      type: "pkcs8",
    }) as string,
  });
}

export class WorkerConfigurationService {
  constructor(private readonly source: DataSource) {}

  async catalog(): Promise<WorkerCreationCatalog> {
    const [avatars, tools] = await Promise.all([
      this.source.query(
        `SELECT avatars.id, avatars.name,
                avatar_versions.version, avatar_versions.license,
                avatar_versions.capabilities,
                avatar_versions.manifest ->> 'thumbnail' AS thumbnail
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
        avatars.map(({ thumbnail, ...avatar }) =>
          Object.freeze({
            ...avatar,
            capabilities: Object.freeze({ ...avatar.capabilities }),
            ...(thumbnail ? { thumbnail } : {}),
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

  async remoteServer(workerId: string): Promise<WorkerRemoteServerView> {
    await this.requireWorker(this.source.manager, workerId);
    const rows = (await this.source.query(
      `SELECT host, username, report_path AS "reportPath",
              public_key AS "publicKey", updated_at AS "updatedAt"
       FROM worker_remote_servers WHERE worker_id = $1`,
      [workerId],
    )) as RemoteServerRow[];
    return this.remoteServerView(rows[0]);
  }

  async ensureRemoteServerIdentity(
    workerId: string,
    operatorId: string,
  ): Promise<WorkerRemoteServerView> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      await this.requireWorker(manager, workerId, true);
      const existing = await this.remoteServerRow(manager, workerId);
      if (existing) return this.remoteServerView(existing);
      const identity = createWorkerSshIdentity(workerId);
      const rows = (await manager.query(
        `INSERT INTO worker_remote_servers
           (worker_id, public_key, private_key_pem)
         VALUES ($1, $2, $3)
         RETURNING host, username, report_path AS "reportPath",
                   public_key AS "publicKey", updated_at AS "updatedAt"`,
        [workerId, identity.publicKey, identity.privateKeyPem],
      )) as RemoteServerRow[];
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type,
            resource_id, result, metadata)
         VALUES ('operator', $1, $2::uuid, 'worker.remote-ssh-key.generate',
                 'worker_remote_server', ($2::uuid)::text, 'success', '{}'::jsonb)`,
        [operatorId, workerId],
      );
      return this.remoteServerView(rows[0]);
    });
  }

  async configureRemoteServer(
    workerId: string,
    input: WorkerRemoteServerInput,
    operatorId: string,
  ): Promise<WorkerRemoteServerView> {
    return this.source.transaction("READ COMMITTED", async (manager) => {
      await this.requireWorker(manager, workerId, true);
      let identity = await this.remoteServerRow(manager, workerId);
      if (!identity) {
        const generated = createWorkerSshIdentity(workerId);
        const rows = (await manager.query(
          `INSERT INTO worker_remote_servers
             (worker_id, public_key, private_key_pem)
           VALUES ($1, $2, $3)
           RETURNING host, username, report_path AS "reportPath",
                     public_key AS "publicKey", updated_at AS "updatedAt"`,
          [workerId, generated.publicKey, generated.privateKeyPem],
        )) as RemoteServerRow[];
        identity = rows[0];
      }
      if (!identity) throw new Error("Worker SSH identity was not persisted");
      const rows = mutationRows<RemoteServerRow>(
        await manager.query(
          `UPDATE worker_remote_servers
         SET host = $2, username = $3, report_path = $4
         WHERE worker_id = $1
         RETURNING host, username, report_path AS "reportPath",
                   public_key AS "publicKey", updated_at AS "updatedAt"`,
          [workerId, input.host, input.username, input.reportPath],
        ),
      );
      await manager.query(
        `INSERT INTO audit_logs
           (actor_type, actor_id, worker_id, action, resource_type,
            resource_id, result, metadata)
         VALUES ('operator', $1, $2::uuid, 'worker.remote-server.configure',
                 'worker_remote_server', ($2::uuid)::text, 'success',
                 '{"fields":["host","username","reportPath"]}'::jsonb)`,
        [operatorId, workerId],
      );
      return this.remoteServerView(rows[0]);
    });
  }

  private async remoteServerRow(
    manager: EntityManager,
    workerId: string,
  ): Promise<RemoteServerRow | undefined> {
    const rows = (await manager.query(
      `SELECT host, username, report_path AS "reportPath",
              public_key AS "publicKey", updated_at AS "updatedAt"
       FROM worker_remote_servers WHERE worker_id = $1 FOR UPDATE`,
      [workerId],
    )) as RemoteServerRow[];
    return rows[0];
  }

  private remoteServerView(
    row: RemoteServerRow | undefined,
  ): WorkerRemoteServerView {
    if (!row) return Object.freeze({ configured: false });
    const configured = Boolean(row.host && row.username && row.reportPath);
    return Object.freeze({
      configured,
      publicKey: row.publicKey,
      ...(configured
        ? {
            host: String(row.host),
            username: String(row.username),
            reportPath: String(row.reportPath),
          }
        : {}),
      updatedAt: row.updatedAt,
    });
  }

  private async requireWorker(
    manager: EntityManager,
    workerId: string,
    lock = false,
  ): Promise<void> {
    const rows = (await manager.query(
      `SELECT id FROM workers WHERE id = $1 AND deleted_at IS NULL${lock ? " FOR UPDATE" : " FOR SHARE"}`,
      [workerId],
    )) as Array<{ id: string }>;
    if (!rows[0]) throw new NotFoundException("Worker was not found");
  }
}
