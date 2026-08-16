import type {
  AgentContextSection,
  AgentRuntime,
  JsonValue,
} from "@1122/agent-runtime";
import type { CreateTaskPlanInput, Task } from "@1122/task-protocol";
import type { TaskQueueExecutionContext } from "@1122/task-queue";
import type { Worker } from "@1122/worker-protocol";

export interface AutonomousContextRequest {
  readonly worker: Worker;
  readonly task: Task;
  readonly taskRunId: string;
  readonly signal: AbortSignal;
}

export interface AutonomousContextLoader {
  load(
    request: AutonomousContextRequest,
  ): Promise<readonly AgentContextSection[]>;
}

export interface AutonomousRuntimeResolver {
  resolve(worker: Worker): AgentRuntime;
}

export interface AutonomousPlanningPolicy {
  requiresPlan(task: Task): boolean;
}

export interface AutonomousPlannerRequest extends AutonomousContextRequest {
  readonly runtime: AgentRuntime;
  readonly context: readonly AgentContextSection[];
}

export interface AutonomousPlanner {
  plan(request: AutonomousPlannerRequest): Promise<CreateTaskPlanInput>;
}

export interface AutonomousOutputValidation {
  readonly valid: boolean;
  readonly message?: string;
}

export interface AutonomousOutputValidator {
  validate(
    task: Task,
    output: JsonValue | undefined,
  ): Promise<AutonomousOutputValidation>;
}

export type AutonomousQueueHandler = (
  context: TaskQueueExecutionContext,
) => Promise<void>;
