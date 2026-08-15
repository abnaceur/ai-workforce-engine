import type { ConnectionOptions } from "bullmq";

export interface TaskQueueConfig {
  readonly connection: ConnectionOptions;
  readonly queueName: string;
  readonly prefix: string;
  readonly concurrency: number;
  readonly attempts: number;
  readonly backoffMs: number;
  readonly timeoutMs: number;
  readonly lockDurationMs: number;
  readonly stalledIntervalMs: number;
  readonly maxStalledCount: number;
  readonly cancellationPollMs: number;
}

export function createTaskQueueConnection(
  config: TaskQueueConfig,
): ConnectionOptions {
  const connection = config.connection as {
    readonly tls?: Readonly<Record<string, unknown>>;
  } & Record<string, unknown>;
  return {
    ...connection,
    ...(connection.tls ? { tls: { ...connection.tls } } : {}),
  } as ConnectionOptions;
}

export class TaskQueueConfigError extends Error {
  readonly code = "TASK_QUEUE_CONFIG_INVALID";

  constructor(readonly keys: readonly string[]) {
    super(`Task queue configuration is invalid: ${keys.join(", ")}`);
    this.name = "TaskQueueConfigError";
  }
}

type Environment = Readonly<Record<string, string | undefined>>;

function integer(
  source: Environment,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
  issues: string[],
): number {
  const raw = source[key];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    issues.push(key);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    issues.push(key);
    return fallback;
  }
  return value;
}

function identifier(
  source: Environment,
  key: string,
  fallback: string,
  issues: string[],
): string {
  const value = source[key] ?? fallback;
  if (!/^[a-z][a-z0-9_-]{0,99}$/.test(value)) {
    issues.push(key);
    return fallback;
  }
  return value;
}

function redisConnection(raw: string | undefined, issues: string[]): ConnectionOptions {
  if (!raw) {
    issues.push("TASK_QUEUE_REDIS_URL");
    return { host: "127.0.0.1", port: 6379, db: 0 };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    issues.push("TASK_QUEUE_REDIS_URL");
    return { host: "127.0.0.1", port: 6379, db: 0 };
  }
  if (
    (url.protocol !== "redis:" && url.protocol !== "rediss:") ||
    !url.hostname ||
    url.search ||
    url.hash
  ) {
    issues.push("TASK_QUEUE_REDIS_URL");
    return { host: "127.0.0.1", port: 6379, db: 0 };
  }
  const port = url.port ? Number(url.port) : 6379;
  const database = url.pathname === "/" || !url.pathname
    ? 0
    : Number(url.pathname.slice(1));
  if (
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65_535 ||
    !Number.isSafeInteger(database) ||
    database < 0 ||
    database > 15
  ) {
    issues.push("TASK_QUEUE_REDIS_URL");
    return { host: "127.0.0.1", port: 6379, db: 0 };
  }
  return Object.freeze({
    host: url.hostname,
    port,
    db: database,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  });
}

export function loadTaskQueueConfig(
  source: Environment = process.env,
): TaskQueueConfig {
  const issues: string[] = [];
  const connection = redisConnection(source.TASK_QUEUE_REDIS_URL, issues);
  const queueName = identifier(source, "TASK_QUEUE_NAME", "worker-tasks", issues);
  const prefix = identifier(source, "TASK_QUEUE_PREFIX", "workforce", issues);
  const concurrency = integer(source, "TASK_QUEUE_CONCURRENCY", 4, 1, 100, issues);
  const attempts = integer(source, "TASK_QUEUE_ATTEMPTS", 3, 1, 20, issues);
  const backoffMs = integer(source, "TASK_QUEUE_BACKOFF_MS", 1_000, 1, 3_600_000, issues);
  const timeoutMs = integer(source, "TASK_QUEUE_TIMEOUT_MS", 900_000, 100, 86_400_000, issues);
  const lockDurationMs = integer(source, "TASK_QUEUE_LOCK_MS", 30_000, 1_000, 3_600_000, issues);
  const stalledIntervalMs = integer(
    source,
    "TASK_QUEUE_STALLED_INTERVAL_MS",
    30_000,
    1_000,
    3_600_000,
    issues,
  );
  const maxStalledCount = integer(source, "TASK_QUEUE_MAX_STALLED", 1, 0, 10, issues);
  const cancellationPollMs = integer(
    source,
    "TASK_QUEUE_CANCELLATION_POLL_MS",
    250,
    25,
    10_000,
    issues,
  );
  if (issues.length > 0) throw new TaskQueueConfigError(Object.freeze([...new Set(issues)]));
  return Object.freeze({
    connection,
    queueName,
    prefix,
    concurrency,
    attempts,
    backoffMs,
    timeoutMs,
    lockDurationMs,
    stalledIntervalMs,
    maxStalledCount,
    cancellationPollMs,
  });
}
