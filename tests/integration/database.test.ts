import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";

import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  withTransaction,
  type DatabaseConfig,
} from "@1122/database";
import { Client } from "pg";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const POSTGRES_IMAGE = "postgres:17-alpine";
const POSTGRES_USER = "workforce";
const POSTGRES_PASSWORD = "integration-only-password";
const POSTGRES_DATABASE = "workforce_test";

async function waitForPostgres(connectionString: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError: unknown;

  while (Date.now() < deadline) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      return;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  throw new Error("PostgreSQL test container did not become ready", {
    cause: lastError,
  });
}

async function startPostgres(): Promise<{
  readonly containerName: string;
  readonly connectionString: string;
}> {
  const containerName = `workforce-postgres-test-${process.pid}-${randomUUID().slice(0, 8)}`;
  await execute("docker", [
    "run",
    "--detach",
    "--rm",
    "--name",
    containerName,
    "--env",
    `POSTGRES_USER=${POSTGRES_USER}`,
    "--env",
    `POSTGRES_PASSWORD=${POSTGRES_PASSWORD}`,
    "--env",
    `POSTGRES_DB=${POSTGRES_DATABASE}`,
    "--publish",
    "127.0.0.1::5432",
    POSTGRES_IMAGE,
  ]);

  const { stdout } = await execute("docker", [
    "port",
    containerName,
    "5432/tcp",
  ]);
  const port = stdout.trim().match(/:(\d+)$/)?.[1];
  if (!port) throw new Error(`Could not determine PostgreSQL port: ${stdout}`);

  const connectionString = `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${port}/${POSTGRES_DATABASE}`;
  await waitForPostgres(connectionString);
  return { containerName, connectionString };
}

describe("PostgreSQL persistence foundation", () => {
  let containerName: string | undefined;
  let dataSource: DataSource | undefined;

  beforeAll(async () => {
    const postgres = await startPostgres();
    containerName = postgres.containerName;
    const config: DatabaseConfig = {
      url: postgres.connectionString,
      poolSize: 4,
    };
    dataSource = await initializeDatabase(config);
    await migrateDatabase(dataSource);
    await migrateDatabase(dataSource);
  }, 120_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (containerName)
      await execute("docker", ["stop", "--time", "0", containerName]).catch(
        () => undefined,
      );
  });

  it("applies the complete initial migration to an isolated real database", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const rows = (await source.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `)) as Array<{ table_name: string }>;

    expect(rows.map(({ table_name }) => table_name)).toEqual(
      expect.arrayContaining([
        "audit_logs",
        "domains",
        "meeting_sessions",
        "memory_entries",
        "schema_migrations",
        "skills",
        "task_runs",
        "tasks",
        "tools",
        "worker_events",
        "worker_skills",
        "worker_tools",
        "workers",
        "workstations",
      ]),
    );

    const migrations = (await source.query(
      "SELECT name FROM schema_migrations",
    )) as Array<{ name: string }>;
    expect(migrations).toEqual([
      { name: "InitialWorkforceSchema1722000000000" },
    ]);
  });

  it("seeds system data idempotently", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const first = await seedSystemData(source);
    const second = await seedSystemData(source);
    const rows = (await source.query(
      "SELECT id, version FROM domains WHERE slug = $1 AND deleted_at IS NULL",
      ["digital-marketing"],
    )) as Array<{ id: string; version: number }>;

    expect(second.digitalMarketingDomainId).toBe(
      first.digitalMarketingDomainId,
    );
    expect(rows).toEqual([{ id: first.digitalMarketingDomainId, version: 1 }]);
  });

  it("enforces foreign keys, unique active slugs, and value constraints", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");
    const { digitalMarketingDomainId } = await seedSystemData(source);

    await source.query(
      `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        "mounir",
        "Mounir",
        "Digital Marketing Agent",
        digitalMarketingDomainId,
        "codex-default",
      ],
    );

    await expect(
      source.query(
        `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          "mounir",
          "Duplicate",
          "Agent",
          digitalMarketingDomainId,
          "codex-default",
        ],
      ),
    ).rejects.toMatchObject({ code: "23505" });

    await expect(
      source.query(
        `INSERT INTO workers (slug, name, role, domain_id, runtime_profile_id)
         VALUES ($1, $2, $3, $4, $5)`,
        ["orphan", "Orphan", "Agent", randomUUID(), "codex-default"],
      ),
    ).rejects.toMatchObject({ code: "23503" });

    await expect(
      source.query(
        `INSERT INTO tasks (worker_id, title, objective, priority)
         SELECT id, 'Invalid priority', 'Must fail', 101 FROM workers WHERE slug = 'mounir'`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rolls back all writes when a transaction fails", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    await expect(
      withTransaction(source, async (manager) => {
        await manager.query(
          `INSERT INTO domains (slug, name, description)
           VALUES ($1, $2, $3)`,
          ["rollback-domain", "Rollback Domain", "Must not persist"],
        );
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const rows = (await source.query(
      "SELECT id FROM domains WHERE slug = 'rollback-domain'",
    )) as unknown[];
    expect(rows).toHaveLength(0);
  });

  it("allows a soft-deleted mutable definition to be replaced", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    await source.query(
      `INSERT INTO domains (slug, name, description)
       VALUES ('temporary-domain', 'Temporary Domain', 'Version one')`,
    );
    await source.query(
      "UPDATE domains SET deleted_at = now() WHERE slug = 'temporary-domain'",
    );
    await source.query(
      `INSERT INTO domains (slug, name, description)
       VALUES ('temporary-domain', 'Temporary Domain', 'Replacement')`,
    );

    const rows = (await source.query(
      "SELECT deleted_at FROM domains WHERE slug = 'temporary-domain' ORDER BY created_at",
    )) as Array<{ deleted_at: Date | null }>;
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ deleted_at }) => deleted_at === null)).toHaveLength(
      1,
    );
  });

  it("updates timestamps automatically while preserving creation time", async () => {
    const source = dataSource;
    if (!source) throw new Error("test database is not initialized");

    const before = (await source.query(
      "SELECT created_at, updated_at FROM domains WHERE slug = 'digital-marketing'",
    )) as Array<{ created_at: Date; updated_at: Date }>;
    await source.query(
      "UPDATE domains SET description = description || ' ' WHERE slug = 'digital-marketing'",
    );
    const after = (await source.query(
      "SELECT created_at, updated_at FROM domains WHERE slug = 'digital-marketing'",
    )) as Array<{ created_at: Date; updated_at: Date }>;

    expect(after[0]?.created_at.getTime()).toBe(
      before[0]?.created_at.getTime(),
    );
    expect(after[0]?.updated_at.getTime()).toBeGreaterThanOrEqual(
      before[0]?.updated_at.getTime() ?? 0,
    );
  });
});
