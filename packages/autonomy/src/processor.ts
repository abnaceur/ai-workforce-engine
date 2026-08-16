import type {
  AgentContextSection,
  AgentRun,
  AgentRuntime,
} from "@1122/agent-runtime";
import type { TaskPlanningService, TaskService } from "@1122/task-core";
import type {
  Task,
  TaskPlan,
  TaskPlanStep,
  TaskRunError,
} from "@1122/task-protocol";
import type { TaskQueueExecutionContext } from "@1122/task-queue";
import type { WorkerService } from "@1122/worker-core";
import type { Worker } from "@1122/worker-protocol";

import type {
  AutonomousContextLoader,
  AutonomousOutputValidator,
  AutonomousPlanner,
  AutonomousPlanningPolicy,
  AutonomousRuntimeResolver,
} from "./contracts.js";
import {
  AutonomousExecutionError,
  AutonomousWorkerBusyError,
} from "./errors.js";

function runFailure(run: AgentRun): TaskRunError {
  return Object.freeze({
    code: run.error?.code ?? `AGENT_${run.status.toUpperCase()}`,
    category: run.error?.category ?? "AGENT",
    retryable: run.error?.retryable ?? false,
  });
}

function unexpectedFailure(error: unknown): TaskRunError {
  if (error instanceof AutonomousExecutionError)
    return Object.freeze({
      code: error.code,
      category: "AGENT",
      retryable: error.retryable,
    });
  return Object.freeze({
    code: "AUTONOMOUS_EXECUTION_FAILED",
    category: "UNKNOWN",
    retryable: false,
  });
}

export class AutonomousTaskProcessor {
  constructor(
    private readonly tasks: TaskService,
    private readonly planning: TaskPlanningService,
    private readonly workers: WorkerService,
    private readonly runtimes: AutonomousRuntimeResolver,
    private readonly context: AutonomousContextLoader,
    private readonly planningPolicy: AutonomousPlanningPolicy,
    private readonly planner: AutonomousPlanner,
    private readonly output: AutonomousOutputValidator,
  ) {}

  readonly handle = async (queue: TaskQueueExecutionContext): Promise<void> => {
    const task = await this.tasks.get(queue.taskId);
    if (task.workerId !== queue.workerId)
      throw new AutonomousExecutionError(
        "AUTONOMOUS_QUEUE_CONTEXT_INVALID",
        "Queue worker does not own the task",
        false,
      );
    if (["completed", "failed", "cancelled"].includes(task.status)) return;
    if (task.status !== "queued")
      throw new AutonomousExecutionError(
        "AUTONOMOUS_TASK_ALREADY_ACTIVE",
        "Task is already active",
        true,
      );
    let worker = await this.workers.get(queue.workerId);
    if (worker.status === "ready")
      worker = await this.workers.transition(worker.id, "idle");
    if (worker.status !== "idle")
      throw new AutonomousWorkerBusyError(worker.status);
    const runtime = this.runtimes.resolve(worker);
    await this.workers.transition(worker.id, "working");
    let taskRunId: string | undefined;
    try {
      const claimed = await this.tasks.claim(task.id, {
        runtimeProvider: runtime.descriptor.provider,
        runtimeProfileVersion: runtime.descriptor.version,
        contextSnapshot: {
          autonomous: true,
          queueJobId: queue.jobId,
          queueAttempt: queue.attempt,
        },
      });
      taskRunId = claimed.run.id;
      await this.tasks.run(task.id, taskRunId);
      const sections = await this.context.load({
        worker,
        task,
        taskRunId,
        signal: queue.signal,
      });
      const result = this.planningPolicy.requiresPlan(task)
        ? await this.executePlan(
            worker,
            task,
            taskRunId,
            runtime,
            sections,
            queue.signal,
          )
        : await runtime.startTask({
            task: {
              taskId: task.id,
              workerId: worker.id,
              title: task.title,
              objective: task.objective,
              ...(task.input === undefined ? {} : { input: task.input }),
            },
            runtimeProfileId: worker.runtimeProfileId,
            context: sections,
            signal: queue.signal,
          });
      await this.finish(task, taskRunId, result);
    } catch (error) {
      if (!taskRunId) throw error;
      await this.tasks.fail(task.id, taskRunId, {
        error: unexpectedFailure(error),
      });
    } finally {
      const latest = await this.workers.get(worker.id).catch(() => undefined);
      if (latest?.status === "working")
        await this.workers.transition(worker.id, "idle");
    }
  };

  private async executePlan(
    worker: Worker,
    task: Task,
    taskRunId: string,
    runtime: AgentRuntime,
    context: readonly AgentContextSection[],
    signal: AbortSignal,
  ): Promise<AgentRun> {
    const planInput = await this.planner.plan({
      worker,
      task,
      taskRunId,
      runtime,
      context,
      signal,
    });
    let plan = await this.planning.create(task.id, taskRunId, planInput);
    let prior: AgentRun | undefined;
    for (const step of plan.steps) {
      plan = await this.planning.startStep(task.id, taskRunId, step.id);
      const current = plan.steps.find(({ id }) => id === step.id) ?? step;
      const result = prior
        ? await runtime.continueTask({
            runId: prior.id,
            taskId: task.id,
            workerId: worker.id,
            runtimeProfileId: worker.runtimeProfileId,
            continuation: {
              step: {
                position: current.position,
                title: current.title,
                objective: current.objective,
              },
              ...(prior.output === undefined
                ? {}
                : { previousOutput: prior.output }),
            },
            signal,
          })
        : await runtime.startTask({
            task: {
              taskId: task.id,
              workerId: worker.id,
              title: current.title,
              objective: current.objective,
              ...(task.input === undefined ? {} : { input: task.input }),
            },
            runtimeProfileId: worker.runtimeProfileId,
            context,
            signal,
          });
      if (result.status !== "completed") {
        await this.failPlanStep(task, taskRunId, current, result);
        return result;
      }
      plan = await this.planning.completeStep(task.id, taskRunId, current.id, {
        ...(result.output === undefined ? {} : { output: result.output }),
      });
      prior = result;
    }
    if (!prior || plan.status !== "completed")
      throw new AutonomousExecutionError(
        "AUTONOMOUS_PLAN_INCOMPLETE",
        "Autonomous execution plan did not complete",
        false,
      );
    return prior;
  }

  private async failPlanStep(
    task: Task,
    taskRunId: string,
    step: TaskPlanStep,
    result: AgentRun,
  ): Promise<TaskPlan> {
    return this.planning.failStep(task.id, taskRunId, step.id, {
      error: runFailure(result),
    });
  }

  private async finish(
    task: Task,
    taskRunId: string,
    result: AgentRun,
  ): Promise<void> {
    if (result.status === "cancelled") {
      await this.tasks.cancel(task.id);
      return;
    }
    if (result.status !== "completed") {
      await this.tasks.fail(task.id, taskRunId, { error: runFailure(result) });
      return;
    }
    const validation = await this.output.validate(task, result.output);
    if (!validation.valid) {
      await this.tasks.fail(task.id, taskRunId, {
        error: {
          code: "AUTONOMOUS_OUTPUT_INVALID",
          category: "VALIDATION",
          retryable: false,
          ...(validation.message ? { message: validation.message } : {}),
        },
      });
      return;
    }
    await this.tasks.complete(task.id, taskRunId, result.output);
  }
}
