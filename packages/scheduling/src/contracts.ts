import type { JsonValue, Task } from "@1122/task-protocol";

export interface WorkerSchedule {
  readonly id: string;
  readonly workerId: string;
  readonly name: string;
  readonly cronExpression: string;
  readonly timezone: string;
  readonly enabled: boolean;
  readonly taskTitle: string;
  readonly taskObjective: string;
  readonly taskInput?: JsonValue;
  readonly priority: number;
  readonly nextRunAt?: Date;
  readonly lastRunAt?: Date;
  readonly lastTaskId?: string;
  readonly lastStatus?: "task_created" | "failed";
  readonly failure?: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateWorkerScheduleInput {
  readonly workerId: string;
  readonly name: string;
  readonly cronExpression: string;
  readonly timezone: string;
  readonly enabled?: boolean;
  readonly taskTitle: string;
  readonly taskObjective: string;
  readonly taskInput?: JsonValue;
  readonly priority?: number;
}

export interface UpdateWorkerScheduleInput {
  readonly expectedVersion: number;
  readonly name?: string;
  readonly cronExpression?: string;
  readonly timezone?: string;
  readonly taskTitle?: string;
  readonly taskObjective?: string;
  readonly taskInput?: JsonValue;
  readonly priority?: number;
}

export interface ScheduleClaim {
  readonly runId: string;
  readonly schedule: WorkerSchedule;
  readonly scheduledFor: Date;
  readonly leaseUntil: Date;
}

export interface ScheduleTickResult {
  readonly claimed: number;
  readonly created: readonly Task[];
  readonly failed: ReadonlyArray<{
    readonly scheduleId: string;
    readonly runId: string;
    readonly error: string;
  }>;
}
