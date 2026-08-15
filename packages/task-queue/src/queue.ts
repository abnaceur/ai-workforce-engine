import { Queue, type Job } from "bullmq";

import {
  createTaskQueueConnection,
  type TaskQueueConfig,
} from "./config.js";
import {
  NOOP_TASK_QUEUE_TELEMETRY,
  type DeadLetterTask,
  type EnqueuedTask,
  type EnqueueTaskInput,
  type TaskCancellationResult,
  type TaskQueueJobState,
  type TaskQueueMessage,
  type TaskQueueTelemetry,
  type TaskQueueTelemetryEvent,
} from "./contracts.js";
import { TaskQueueError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const TASK_QUEUE_JOB_NAME = "execute-task" as const;

export function deadLetterQueueName(queueName: string): string {
  return `${queueName}-dead-letter`;
}

export function cancellationKey(config: TaskQueueConfig, taskId: string): string {
  return `${config.prefix}:${config.queueName}:cancellation:${taskId}`;
}

function validateEnqueue(input: EnqueueTaskInput): void {
  if (
    !UUID.test(input.taskId) ||
    !UUID.test(input.workerId) ||
    !Number.isInteger(input.priority) ||
    input.priority < 0 ||
    input.priority > 100
  )
    throw new TaskQueueError(
      "TASK_QUEUE_VALIDATION",
      "Task queue input is invalid",
      false,
    );
}

async function record(
  telemetry: TaskQueueTelemetry,
  event: TaskQueueTelemetryEvent,
  attributes: Readonly<Record<string, string | number | boolean>>,
): Promise<void> {
  try {
    await telemetry.record(event, attributes);
  } catch {
    // Telemetry must never change queue delivery semantics.
  }
}

export class BullTaskQueue {
  readonly queue: Queue<TaskQueueMessage, void, typeof TASK_QUEUE_JOB_NAME>;
  readonly deadLetterQueue: Queue<DeadLetterTask, void, "dead-letter-task">;

  constructor(
    readonly config: TaskQueueConfig,
    private readonly telemetry: TaskQueueTelemetry = NOOP_TASK_QUEUE_TELEMETRY,
  ) {
    this.queue = new Queue(config.queueName, {
      connection: createTaskQueueConnection(config),
      prefix: config.prefix,
    });
    this.deadLetterQueue = new Queue(deadLetterQueueName(config.queueName), {
      connection: createTaskQueueConnection(config),
      prefix: config.prefix,
    });
  }

  async waitUntilReady(): Promise<void> {
    await Promise.all([
      this.queue.waitUntilReady(),
      this.deadLetterQueue.waitUntilReady(),
    ]);
  }

  async enqueue(input: EnqueueTaskInput): Promise<EnqueuedTask> {
    validateEnqueue(input);
    const existing = await this.queue.getJob(input.taskId);
    if (existing) {
      await record(this.telemetry, "task_queue.deduplicated", {
        taskId: input.taskId,
        workerId: input.workerId,
      });
      return Object.freeze({ jobId: input.taskId, deduplicated: true });
    }
    const client = await this.queue.client;
    await client.del(cancellationKey(this.config, input.taskId));
    const data: TaskQueueMessage = Object.freeze({
      schemaVersion: 1,
      taskId: input.taskId,
      workerId: input.workerId,
      enqueuedAt: new Date().toISOString(),
    });
    const job = await this.queue.add(TASK_QUEUE_JOB_NAME, data, {
      jobId: input.taskId,
      deduplication: { id: input.taskId },
      attempts: this.config.attempts,
      backoff: { type: "exponential", delay: this.config.backoffMs },
      priority: 101 - input.priority,
      removeOnComplete: false,
      removeOnFail: false,
      sizeLimit: 16_384,
      stackTraceLimit: 10,
    });
    await record(this.telemetry, "task_queue.enqueued", {
      taskId: input.taskId,
      workerId: input.workerId,
      jobId: job.id ?? input.taskId,
    });
    return Object.freeze({ jobId: job.id ?? input.taskId, deduplicated: false });
  }

  async state(taskId: string): Promise<TaskQueueJobState> {
    if (!UUID.test(taskId))
      throw new TaskQueueError(
        "TASK_QUEUE_VALIDATION",
        "Task id is invalid",
        false,
      );
    const job = await this.queue.getJob(taskId);
    return job ? job.getState() : "unknown";
  }

  async waitUntilFinished(taskId: string, timeoutMs = 30_000): Promise<void> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 86_400_000)
      throw new TaskQueueError(
        "TASK_QUEUE_VALIDATION",
        "Task queue wait timeout is invalid",
        false,
      );
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const job = await this.requireJob(taskId);
      const state = await job.getState();
      if (state === "completed") return;
      if (state === "failed") {
        const client = await this.queue.client;
        const cancellationRequested = await client.get(
          cancellationKey(this.config, taskId),
        );
        const cancelled =
          cancellationRequested === "1" ||
          (job.failedReason?.includes("TASK_QUEUE_CANCELLED") ?? false);
        throw new TaskQueueError(
          cancelled ? "TASK_QUEUE_CANCELLED" : "TASK_QUEUE_JOB_FAILED",
          cancelled
            ? "Task queue execution was cancelled"
            : "Task queue execution failed",
          false,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new TaskQueueError(
      "TASK_QUEUE_WAIT_TIMEOUT",
      "Timed out waiting for task queue completion",
      true,
    );
  }

  async cancel(taskId: string): Promise<TaskCancellationResult> {
    const job = await this.queue.getJob(taskId);
    if (!job) return "not-found";
    const state = await job.getState();
    if (state === "completed" || state === "failed") return "terminal";
    if (state !== "active") {
      try {
        await job.remove();
        await record(this.telemetry, "task_queue.cancelled", {
          taskId,
          active: false,
        });
        return "cancelled";
      } catch {
        // The job may have become active between the state check and removal.
      }
    }
    const client = await this.queue.client;
    await client.set(
      cancellationKey(this.config, taskId),
      "1",
      { PX: Math.max(this.config.timeoutMs * 2, 60_000) },
    );
    await record(this.telemetry, "task_queue.cancelled", {
      taskId,
      active: true,
    });
    return "requested";
  }

  async retryDeadLetter(taskId: string): Promise<void> {
    const job = await this.requireJob(taskId);
    if ((await job.getState()) !== "failed")
      throw new TaskQueueError(
        "TASK_QUEUE_RETRY_INVALID",
        "Only failed queue jobs can be retried",
        false,
      );
    await job.retry("failed", {
      resetAttemptsMade: true,
      resetAttemptsStarted: true,
    });
    const deadLetter = await this.deadLetterQueue.getJob(taskId);
    await deadLetter?.remove();
  }

  async listDeadLetters(start = 0, end = 99): Promise<readonly DeadLetterTask[]> {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      end - start > 999
    )
      throw new TaskQueueError(
        "TASK_QUEUE_VALIDATION",
        "Dead-letter range is invalid",
        false,
      );
    const jobs = await this.deadLetterQueue.getJobs(
      ["waiting", "active", "completed", "failed", "delayed", "prioritized"],
      start,
      end,
      true,
    );
    return Object.freeze(jobs.map(({ data }) => Object.freeze({ ...data })));
  }

  async counts(): Promise<Readonly<Record<string, number>>> {
    return Object.freeze(
      await this.queue.getJobCounts(
        "waiting",
        "active",
        "delayed",
        "prioritized",
        "completed",
        "failed",
      ),
    );
  }

  async close(): Promise<void> {
    await this.queue.close();
    await this.deadLetterQueue.close();
  }

  private async requireJob(
    taskId: string,
  ): Promise<Job<TaskQueueMessage, void, typeof TASK_QUEUE_JOB_NAME>> {
    const job = await this.queue.getJob(taskId);
    if (!job)
      throw new TaskQueueError(
        "TASK_QUEUE_JOB_NOT_FOUND",
        "Task queue job was not found",
        false,
      );
    return job;
  }
}
