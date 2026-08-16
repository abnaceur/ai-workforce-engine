import { randomUUID } from "node:crypto";
import {
  BullTaskQueue,
  BullTaskWorker,
  loadTaskQueueConfig,
  TaskQueueError,
  type TaskQueueConfig,
  type TaskQueueTelemetryEvent,
} from "@1122/task-queue";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  restartTestRedis,
  startTestRedis,
  stopTestRedis,
} from "../support/redis.js";

describe("durable BullMQ task queue", () => {
  let containerName: string | undefined;
  let connectionString: string;

  beforeAll(async () => {
    const redis = await startTestRedis();
    containerName = redis.containerName;
    connectionString = redis.connectionString;
  }, 120_000);

  afterAll(async () => {
    await stopTestRedis(containerName);
  });

  function config(
    overrides: Readonly<Record<string, string>> = {},
  ): TaskQueueConfig {
    return loadTaskQueueConfig({
      TASK_QUEUE_REDIS_URL: connectionString,
      TASK_QUEUE_NAME: `queue-${randomUUID().slice(0, 8)}`,
      TASK_QUEUE_PREFIX: `test-${randomUUID().slice(0, 8)}`,
      TASK_QUEUE_CONCURRENCY: "2",
      TASK_QUEUE_ATTEMPTS: "3",
      TASK_QUEUE_BACKOFF_MS: "50",
      TASK_QUEUE_TIMEOUT_MS: "5000",
      TASK_QUEUE_LOCK_MS: "3000",
      TASK_QUEUE_STALLED_INTERVAL_MS: "1000",
      TASK_QUEUE_MAX_STALLED: "1",
      TASK_QUEUE_CANCELLATION_POLL_MS: "25",
      ...overrides,
    });
  }

  it("retains an idempotent accepted task across producer and Redis restarts", async () => {
    const queueConfig = config();
    const taskId = randomUUID();
    const workerId = randomUUID();
    const firstQueue = new BullTaskQueue(queueConfig);
    await firstQueue.waitUntilReady();
    await expect(
      firstQueue.enqueue({ taskId, workerId, priority: 50 }),
    ).resolves.toEqual({ jobId: taskId, deduplicated: false });
    await expect(
      firstQueue.enqueue({ taskId, workerId, priority: 50 }),
    ).resolves.toEqual({ jobId: taskId, deduplicated: true });
    expect(await firstQueue.counts()).toMatchObject({ prioritized: 1 });
    await firstQueue.close();

    if (!containerName) throw new Error("Redis container is missing");
    await restartTestRedis(containerName);

    const recoveredQueue = new BullTaskQueue(queueConfig);
    const handled: string[] = [];
    const worker = new BullTaskWorker(queueConfig, async ({ taskId: id }) => {
      handled.push(id);
    });
    try {
      await recoveredQueue.waitUntilReady();
      await worker.waitUntilReady();
      worker.start();
      await recoveredQueue.waitUntilFinished(taskId, 10_000);
      expect(handled).toEqual([taskId]);
      await expect(recoveredQueue.state(taskId)).resolves.toBe("completed");
    } finally {
      await worker.close();
      await recoveredQueue.close();
    }
  }, 60_000);

  it("retries with backoff, dead-letters exhaustion, and supports manual recovery", async () => {
    const queueConfig = config();
    const queue = new BullTaskQueue(queueConfig);
    const retryTaskId = randomUUID();
    const deadTaskId = randomUUID();
    const attempts = new Map<string, number>();
    let recoverDeadTask = false;
    const telemetry: TaskQueueTelemetryEvent[] = [];
    const worker = new BullTaskWorker(
      queueConfig,
      async ({ taskId }) => {
        const attempt = (attempts.get(taskId) ?? 0) + 1;
        attempts.set(taskId, attempt);
        if (taskId === retryTaskId && attempt < 3) throw new Error("transient");
        if (taskId === deadTaskId && !recoverDeadTask) {
          const error = new Error("provider unavailable");
          error.name = "PROVIDER_UNAVAILABLE";
          throw error;
        }
      },
      {
        record: (event) => {
          telemetry.push(event);
        },
      },
    );
    try {
      await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);
      worker.start();
      await queue.enqueue({
        taskId: retryTaskId,
        workerId: randomUUID(),
        priority: 80,
      });
      await queue.waitUntilFinished(retryTaskId, 10_000);
      expect(attempts.get(retryTaskId)).toBe(3);
      expect(
        telemetry.filter((event) => event === "task_queue.retrying"),
      ).toHaveLength(2);

      await queue.enqueue({
        taskId: deadTaskId,
        workerId: randomUUID(),
        priority: 40,
      });
      await expect(
        queue.waitUntilFinished(deadTaskId, 10_000),
      ).rejects.toThrow();
      expect(attempts.get(deadTaskId)).toBe(3);
      await expect(queue.listDeadLetters()).resolves.toEqual([
        expect.objectContaining({
          taskId: deadTaskId,
          attemptsMade: 3,
          errorCode: "PROVIDER_UNAVAILABLE",
        }),
      ]);
      expect((await queue.queue.getJob(deadTaskId))?.failedReason).toBe(
        "PROVIDER_UNAVAILABLE",
      );

      recoverDeadTask = true;
      await queue.retryDeadLetter(deadTaskId);
      await queue.waitUntilFinished(deadTaskId, 10_000);
      expect(attempts.get(deadTaskId)).toBe(4);
      await expect(queue.listDeadLetters()).resolves.toEqual([]);
    } finally {
      await worker.close();
      await queue.close();
    }
  }, 60_000);

  it("enforces worker concurrency and canonical priority order", async () => {
    const queueConfig = config({ TASK_QUEUE_CONCURRENCY: "2" });
    const queue = new BullTaskQueue(queueConfig);
    const activeOrder: string[] = [];
    let active = 0;
    let maximumActive = 0;
    const worker = new BullTaskWorker(queueConfig, async ({ taskId }) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      activeOrder.push(taskId);
      await new Promise((resolve) => setTimeout(resolve, 100));
      active -= 1;
    });
    const low = randomUUID();
    const high = randomUUID();
    const remaining = [randomUUID(), randomUUID(), randomUUID()];
    try {
      await queue.waitUntilReady();
      await queue.enqueue({ taskId: low, workerId: randomUUID(), priority: 0 });
      await queue.enqueue({
        taskId: high,
        workerId: randomUUID(),
        priority: 100,
      });
      for (const taskId of remaining)
        await queue.enqueue({ taskId, workerId: randomUUID(), priority: 50 });
      await worker.waitUntilReady();
      worker.start();
      await Promise.all(
        [low, high, ...remaining].map((taskId) =>
          queue.waitUntilFinished(taskId, 10_000),
        ),
      );
      expect(activeOrder[0]).toBe(high);
      expect(maximumActive).toBe(2);
    } finally {
      await worker.close();
      await queue.close();
    }
  }, 30_000);

  it("times out cooperatively and creates an inspectable dead letter", async () => {
    const queueConfig = config({
      TASK_QUEUE_ATTEMPTS: "1",
      TASK_QUEUE_TIMEOUT_MS: "100",
    });
    const queue = new BullTaskQueue(queueConfig);
    const taskId = randomUUID();
    const telemetry: TaskQueueTelemetryEvent[] = [];
    const worker = new BullTaskWorker(
      queueConfig,
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        }),
      {
        record: (event) => {
          telemetry.push(event);
        },
      },
    );
    try {
      await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);
      worker.start();
      await queue.enqueue({ taskId, workerId: randomUUID(), priority: 50 });
      await expect(queue.waitUntilFinished(taskId, 10_000)).rejects.toThrow(
        "execution failed",
      );
      expect(telemetry).toContain("task_queue.timed_out");
      await expect(queue.listDeadLetters()).resolves.toEqual([
        expect.objectContaining({
          taskId,
          errorCode: "TASK_QUEUE_TIMEOUT",
        }),
      ]);
    } finally {
      await worker.close();
      await queue.close();
    }
  }, 30_000);

  it("does not retry non-retryable handler failures and dead-letters them", async () => {
    const queueConfig = config({ TASK_QUEUE_ATTEMPTS: "3" });
    const queue = new BullTaskQueue(queueConfig);
    const taskId = randomUUID();
    let attempts = 0;
    const worker = new BullTaskWorker(queueConfig, async () => {
      attempts += 1;
      throw new TaskQueueError(
        "AUTONOMOUS_QUEUE_CONTEXT_INVALID",
        "Invalid queue context",
        false,
      );
    });
    try {
      await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);
      worker.start();
      await queue.enqueue({ taskId, workerId: randomUUID(), priority: 50 });
      await expect(queue.waitUntilFinished(taskId, 10_000)).rejects.toThrow();
      expect(attempts).toBe(1);
      await expect(queue.listDeadLetters()).resolves.toEqual([
        expect.objectContaining({
          taskId,
          attemptsMade: 1,
          errorCode: "AUTONOMOUS_QUEUE_CONTEXT_INVALID",
        }),
      ]);
    } finally {
      await worker.close();
      await queue.close();
    }
  }, 30_000);

  it("cancels waiting jobs immediately and active jobs through AbortSignal", async () => {
    const queueConfig = config({ TASK_QUEUE_ATTEMPTS: "3" });
    const queue = new BullTaskQueue(queueConfig);
    const waitingTaskId = randomUUID();
    await queue.waitUntilReady();
    await queue.enqueue({
      taskId: waitingTaskId,
      workerId: randomUUID(),
      priority: 50,
    });
    await expect(queue.cancel(waitingTaskId)).resolves.toBe("cancelled");
    await expect(queue.state(waitingTaskId)).resolves.toBe("unknown");

    const activeTaskId = randomUUID();
    let started!: () => void;
    const active = new Promise<void>((resolve) => {
      started = resolve;
    });
    const worker = new BullTaskWorker(queueConfig, ({ signal }) => {
      started();
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    });
    try {
      await worker.waitUntilReady();
      worker.start();
      await queue.enqueue({
        taskId: activeTaskId,
        workerId: randomUUID(),
        priority: 50,
      });
      await active;
      await expect(queue.cancel(activeTaskId)).resolves.toBe("requested");
      await expect(
        queue.waitUntilFinished(activeTaskId, 10_000),
      ).rejects.toMatchObject({ code: "TASK_QUEUE_CANCELLED" });
      await expect(queue.state(activeTaskId)).resolves.toBe("failed");
      await expect(queue.listDeadLetters()).resolves.toEqual([]);
    } finally {
      await worker.close();
      await queue.close();
    }
  }, 30_000);

  it("recovers a locked task after an execution process crashes", async () => {
    const queueConfig = config({
      TASK_QUEUE_ATTEMPTS: "2",
      TASK_QUEUE_LOCK_MS: "1000",
      TASK_QUEUE_STALLED_INTERVAL_MS: "1000",
    });
    const queue = new BullTaskQueue(queueConfig);
    const taskId = randomUUID();
    let started!: () => void;
    const active = new Promise<void>((resolve) => {
      started = resolve;
    });
    const crashedWorker = new BullTaskWorker(queueConfig, () => {
      started();
      return new Promise(() => undefined);
    });
    const recovered: string[] = [];
    const recoveryWorker = new BullTaskWorker(
      queueConfig,
      async ({ taskId: recoveredTaskId }) => {
        recovered.push(recoveredTaskId);
      },
    );
    try {
      await Promise.all([
        queue.waitUntilReady(),
        crashedWorker.waitUntilReady(),
      ]);
      crashedWorker.start();
      await queue.enqueue({ taskId, workerId: randomUUID(), priority: 50 });
      await active;
      await crashedWorker.close(true);

      await recoveryWorker.waitUntilReady();
      recoveryWorker.start();
      await queue.waitUntilFinished(taskId, 10_000);
      expect(recovered).toEqual([taskId]);
      await expect(queue.state(taskId)).resolves.toBe("completed");
    } finally {
      await crashedWorker.close(true).catch(() => undefined);
      await recoveryWorker.close(true);
      await queue.close();
    }
  }, 30_000);
});
