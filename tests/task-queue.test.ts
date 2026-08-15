import {
  TaskQueueConfigError,
  cancellationKey,
  deadLetterQueueName,
  loadTaskQueueConfig,
} from "@1122/task-queue";
import { describe, expect, it } from "vitest";

describe("task queue configuration", () => {
  it("parses a bounded Redis and execution policy without exposing credentials", () => {
    const config = loadTaskQueueConfig({
      TASK_QUEUE_REDIS_URL: "rediss://queue-user:queue-password@redis.example:6380/2",
      TASK_QUEUE_NAME: "production-tasks",
      TASK_QUEUE_PREFIX: "workforce-prod",
      TASK_QUEUE_CONCURRENCY: "12",
      TASK_QUEUE_ATTEMPTS: "5",
      TASK_QUEUE_BACKOFF_MS: "2000",
      TASK_QUEUE_TIMEOUT_MS: "60000",
      TASK_QUEUE_LOCK_MS: "15000",
      TASK_QUEUE_STALLED_INTERVAL_MS: "5000",
      TASK_QUEUE_MAX_STALLED: "2",
      TASK_QUEUE_CANCELLATION_POLL_MS: "100",
    });
    expect(config).toMatchObject({
      connection: {
        host: "redis.example",
        port: 6380,
        db: 2,
        username: "queue-user",
        password: "queue-password",
        tls: {},
        maxRetriesPerRequest: null,
      },
      queueName: "production-tasks",
      prefix: "workforce-prod",
      concurrency: 12,
      attempts: 5,
      backoffMs: 2_000,
      timeoutMs: 60_000,
    });
    expect(deadLetterQueueName(config.queueName)).toBe(
      "production-tasks-dead-letter",
    );
    expect(cancellationKey(config, "task-id")).toBe(
      "workforce-prod:production-tasks:cancellation:task-id",
    );
  });

  it("fails fast for missing or unsafe configuration and redacts the URL", () => {
    expect(() => loadTaskQueueConfig({})).toThrowError(TaskQueueConfigError);
    const error = (() => {
      try {
        loadTaskQueueConfig({
          TASK_QUEUE_REDIS_URL: "https://user:super-secret@example.com/0",
          TASK_QUEUE_CONCURRENCY: "0",
          TASK_QUEUE_TIMEOUT_MS: "forever",
        });
      } catch (value) {
        return value;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(TaskQueueConfigError);
    expect(String(error)).toContain("TASK_QUEUE_REDIS_URL");
    expect(String(error)).not.toContain("super-secret");
  });
});
