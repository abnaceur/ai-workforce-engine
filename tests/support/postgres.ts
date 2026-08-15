import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";

import { Client } from "pg";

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

export interface TestPostgres {
  readonly containerName: string;
  readonly connectionString: string;
}

export async function startTestPostgres(): Promise<TestPostgres> {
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

export async function stopTestPostgres(
  containerName: string | undefined,
): Promise<void> {
  if (!containerName) return;
  await execute("docker", ["stop", "--time", "0", containerName]).catch(
    () => undefined,
  );
}
