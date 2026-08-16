import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";

import { createTaskQueueConnection, type TaskQueueConfig } from "./config.js";
import {
  NOOP_TASK_QUEUE_TELEMETRY,
  type DeadLetterTask,
  type TaskQueueHandler,
  type TaskQueueMessage,
  type TaskQueueTelemetry,
  type TaskQueueTelemetryEvent,
} from "./contracts.js";
import {
  TaskQueueCancelledError,
  TaskQueueError,
  TaskQueueTimeoutError,
} from "./errors.js";
import {
  TASK_QUEUE_JOB_NAME,
  cancellationKey,
  deadLetterQueueName,
} from "./queue.js";

async function record(
  telemetry: TaskQueueTelemetry,
  event: TaskQueueTelemetryEvent,
  attributes: Readonly<Record<string, string | number | boolean>>,
): Promise<void> {
  try {
    await telemetry.record(event, attributes);
  } catch {
    // Telemetry must never change task execution semantics.
  }
}

function errorCode(error: unknown): string {
  if (error instanceof TaskQueueError) return error.code;
  if (error instanceof Error && /^[A-Z][A-Z0-9_]{1,99}$/.test(error.name))
    return error.name;
  return "TASK_QUEUE_HANDLER_FAILED";
}

export class BullTaskWorker {
  private readonly worker: Worker<
    TaskQueueMessage,
    void,
    typeof TASK_QUEUE_JOB_NAME
  >;
  private readonly controlQueue: Queue<TaskQueueMessage>;
  private readonly deadLetterQueue: Queue<
    DeadLetterTask,
    void,
    "dead-letter-task"
  >;
  private readonly activeCleanups = new Set<() => Promise<void>>();
  private running = false;
  private runPromise: Promise<void> | undefined;

  constructor(
    private readonly config: TaskQueueConfig,
    private readonly handler: TaskQueueHandler,
    private readonly telemetry: TaskQueueTelemetry = NOOP_TASK_QUEUE_TELEMETRY,
  ) {
    this.controlQueue = new Queue(config.queueName, {
      connection: createTaskQueueConnection(config),
      prefix: config.prefix,
    });
    this.deadLetterQueue = new Queue(deadLetterQueueName(config.queueName), {
      connection: createTaskQueueConnection(config),
      prefix: config.prefix,
    });
    this.worker = new Worker(config.queueName, (job) => this.process(job), {
      connection: createTaskQueueConnection(config),
      prefix: config.prefix,
      autorun: false,
      concurrency: config.concurrency,
      lockDuration: config.lockDurationMs,
      stalledInterval: config.stalledIntervalMs,
      maxStalledCount: config.maxStalledCount,
    });
    this.worker.on("error", (error) => {
      void record(this.telemetry, "task_queue.worker_error", {
        errorCode: errorCode(error),
      });
    });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.runPromise = this.worker.run().catch(() => undefined);
  }

  async waitUntilReady(): Promise<void> {
    await Promise.all([
      this.worker.waitUntilReady(),
      this.controlQueue.waitUntilReady(),
      this.deadLetterQueue.waitUntilReady(),
    ]);
  }

  async close(force = false): Promise<void> {
    if (force)
      await Promise.all([...this.activeCleanups].map((cleanup) => cleanup()));
    await this.worker.close(force);
    if (!force) await this.runPromise;
    await this.controlQueue.close();
    await this.deadLetterQueue.close();
    this.running = false;
  }

  private async process(
    job: Job<TaskQueueMessage, void, typeof TASK_QUEUE_JOB_NAME>,
  ): Promise<void> {
    if (job.name !== TASK_QUEUE_JOB_NAME || job.data.schemaVersion !== 1)
      throw new UnrecoverableError("TASK_QUEUE_MESSAGE_INVALID");
    const jobId = job.id;
    if (!jobId) throw new UnrecoverableError("TASK_QUEUE_MESSAGE_INVALID");
    const attempt = job.attemptsMade + 1;
    const controller = new AbortController();
    let stopped = false;
    let pollingPromise: Promise<void> | undefined;
    const timeout = setTimeout(() => {
      controller.abort(new TaskQueueTimeoutError());
    }, this.config.timeoutMs);
    const pollCancellation = async (): Promise<void> => {
      if (pollingPromise || stopped || controller.signal.aborted) return;
      pollingPromise = (async () => {
        const client = await this.controlQueue.client;
        if (
          !stopped &&
          (await client.get(cancellationKey(this.config, job.data.taskId)))
        )
          controller.abort(new TaskQueueCancelledError());
      })()
        .catch(async (error: unknown) => {
          if (!stopped)
            await record(this.telemetry, "task_queue.worker_error", {
              errorCode: errorCode(error),
            });
        })
        .finally(() => {
          pollingPromise = undefined;
        });
      await pollingPromise;
    };
    const poll = setInterval(() => {
      void pollCancellation();
    }, this.config.cancellationPollMs);
    const cleanup = async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timeout);
      clearInterval(poll);
      await pollingPromise;
    };
    this.activeCleanups.add(cleanup);
    await pollCancellation();
    await record(this.telemetry, "task_queue.started", {
      taskId: job.data.taskId,
      workerId: job.data.workerId,
      jobId,
      attempt,
    });

    const aborted = new Promise<never>((_resolve, reject) => {
      if (controller.signal.aborted) reject(controller.signal.reason);
      else
        controller.signal.addEventListener(
          "abort",
          () => reject(controller.signal.reason),
          { once: true },
        );
    });
    const context = Object.freeze({
      ...job.data,
      jobId,
      attempt,
      signal: controller.signal,
    });
    const execution = Promise.resolve().then(() => this.handler(context));
    try {
      await Promise.race([execution, aborted]);
      await record(this.telemetry, "task_queue.completed", {
        taskId: job.data.taskId,
        workerId: job.data.workerId,
        jobId,
        attempt,
      });
    } catch (error) {
      const reason = controller.signal.aborted
        ? controller.signal.reason
        : error;
      if (reason instanceof TaskQueueCancelledError) {
        await record(this.telemetry, "task_queue.cancelled", {
          taskId: job.data.taskId,
          workerId: job.data.workerId,
          jobId,
          active: true,
        });
        throw new UnrecoverableError(reason.code);
      }
      if (reason instanceof TaskQueueTimeoutError)
        await record(this.telemetry, "task_queue.timed_out", {
          taskId: job.data.taskId,
          workerId: job.data.workerId,
          jobId,
          attempt,
        });
      const maximumAttempts = job.opts.attempts ?? 1;
      const unrecoverable =
        reason instanceof TaskQueueError && !reason.retryable;
      if (attempt >= maximumAttempts || unrecoverable)
        await this.deadLetter(job, reason, attempt);
      else
        await record(this.telemetry, "task_queue.retrying", {
          taskId: job.data.taskId,
          workerId: job.data.workerId,
          jobId,
          attempt,
        });
      const code = errorCode(reason);
      if (unrecoverable) throw new UnrecoverableError(code);
      const sanitized = new Error(code);
      sanitized.name = code;
      throw sanitized;
    } finally {
      await cleanup();
      this.activeCleanups.delete(cleanup);
    }
  }

  private async deadLetter(
    job: Job<TaskQueueMessage, void, typeof TASK_QUEUE_JOB_NAME>,
    error: unknown,
    attemptsMade: number,
  ): Promise<void> {
    const jobId = job.id ?? job.data.taskId;
    const data: DeadLetterTask = Object.freeze({
      ...job.data,
      originalJobId: jobId,
      attemptsMade,
      errorCode: errorCode(error),
      failedAt: new Date().toISOString(),
    });
    await this.deadLetterQueue.add("dead-letter-task", data, {
      jobId: job.data.taskId,
      removeOnComplete: false,
      removeOnFail: false,
    });
    await record(this.telemetry, "task_queue.dead_lettered", {
      taskId: job.data.taskId,
      workerId: job.data.workerId,
      jobId,
      attemptsMade,
      errorCode: data.errorCode,
    });
  }
}
