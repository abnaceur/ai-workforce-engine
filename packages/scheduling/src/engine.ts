import {
  DuplicateTaskIdempotencyError,
  type TaskService,
} from "@1122/task-core";
import type { JsonValue, Task } from "@1122/task-protocol";

import type { ScheduleClaim, ScheduleTickResult } from "./contracts.js";
import type { PostgresScheduleRepository } from "./repository.js";

function taskInput(claim: ScheduleClaim): JsonValue {
  const metadata = Object.freeze({
    scheduleId: claim.schedule.id,
    scheduleRunId: claim.runId,
    scheduledFor: claim.scheduledFor.toISOString(),
    timezone: claim.schedule.timezone,
  });
  const source = claim.schedule.taskInput;
  if (
    source !== undefined &&
    source !== null &&
    typeof source === "object" &&
    !Array.isArray(source)
  )
    return Object.freeze({ ...source, schedule: metadata });
  return Object.freeze({
    ...(source === undefined ? {} : { input: source }),
    schedule: metadata,
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 2_000);
  return "Scheduled task creation failed";
}

export class SchedulingEngine {
  constructor(
    private readonly schedules: PostgresScheduleRepository,
    private readonly tasks: TaskService,
  ) {}

  async tick(
    now = new Date(),
    limit = 100,
    leaseMs = 300_000,
  ): Promise<ScheduleTickResult> {
    const claims = await this.schedules.claimDue(now, limit, leaseMs);
    const created: Task[] = [];
    const failed: Array<{
      scheduleId: string;
      runId: string;
      error: string;
    }> = [];
    for (const claim of claims) {
      const idempotencyKey = `schedule:${claim.schedule.id}:${claim.scheduledFor.toISOString()}`;
      try {
        let task: Task;
        try {
          task = await this.tasks.queue({
            workerId: claim.schedule.workerId,
            title: claim.schedule.taskTitle,
            objective: claim.schedule.taskObjective,
            input: taskInput(claim),
            priority: claim.schedule.priority,
            idempotencyKey,
          });
        } catch (error) {
          if (!(error instanceof DuplicateTaskIdempotencyError)) throw error;
          const recovered = await this.tasks.findByIdempotency(
            claim.schedule.workerId,
            idempotencyKey,
          );
          if (!recovered) throw error;
          task = recovered;
        }
        await this.schedules.completeRun(claim.runId, task.id, now);
        created.push(task);
      } catch (error) {
        const message = errorMessage(error);
        await this.schedules.failRun(claim.runId, message, now);
        failed.push({
          scheduleId: claim.schedule.id,
          runId: claim.runId,
          error: message,
        });
      }
    }
    return Object.freeze({
      claimed: claims.length,
      created: Object.freeze(created),
      failed: Object.freeze(failed.map((value) => Object.freeze(value))),
    });
  }
}
