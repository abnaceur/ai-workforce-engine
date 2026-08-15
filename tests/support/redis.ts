import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { promisify } from "node:util";

const execute = promisify(execFile);
const REDIS_IMAGE =
  "redis@sha256:978f0e01593e65eed801f2402944efcd936d43b5027e4908a7897baf88ed6241";

async function reserveLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : undefined;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (!port) throw new Error("Could not reserve a Redis test port");
  return port;
}

async function waitForRedis(containerName: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const { stdout } = await execute("docker", [
        "exec",
        containerName,
        "redis-cli",
        "ping",
      ]);
      if (stdout.trim() === "PONG") return;
    } catch {
      // Redis is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Redis test container did not become ready");
}

export interface TestRedis {
  readonly containerName: string;
  readonly connectionString: string;
}

export async function startTestRedis(): Promise<TestRedis> {
  const containerName = `workforce-redis-test-${process.pid}-${randomUUID().slice(0, 8)}`;
  const port = await reserveLoopbackPort();
  await execute("docker", [
    "run",
    "--detach",
    "--name",
    containerName,
    "--publish",
    `127.0.0.1:${port}:6379`,
    REDIS_IMAGE,
    "redis-server",
    "--appendonly",
    "yes",
    "--appendfsync",
    "always",
  ]);
  await waitForRedis(containerName);
  return {
    containerName,
    connectionString: `redis://127.0.0.1:${port}/0`,
  };
}

export async function restartTestRedis(containerName: string): Promise<void> {
  await execute("docker", ["stop", "--time", "0", containerName]);
  await execute("docker", ["start", containerName]);
  await waitForRedis(containerName);
}

export async function stopTestRedis(
  containerName: string | undefined,
): Promise<void> {
  if (!containerName) return;
  await execute("docker", ["rm", "--force", containerName]).catch(
    () => undefined,
  );
}
