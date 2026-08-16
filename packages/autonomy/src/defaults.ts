import type {
  AgentContextSection,
  AgentRuntime,
  JsonValue,
} from "@1122/agent-runtime";
import type { AgentRuntimeRegistry } from "@1122/agent-runtime";
import type { Task } from "@1122/task-protocol";
import type { Worker } from "@1122/worker-protocol";

import type {
  AutonomousOutputValidation,
  AutonomousOutputValidator,
  AutonomousPlanner,
  AutonomousPlannerRequest,
  AutonomousPlanningPolicy,
  AutonomousRuntimeResolver,
} from "./contracts.js";
import { AutonomousExecutionError } from "./errors.js";

export class ProfileRuntimeResolver implements AutonomousRuntimeResolver {
  private readonly profiles: ReadonlyMap<string, string>;

  constructor(
    private readonly runtimes: AgentRuntimeRegistry,
    profiles: Readonly<Record<string, string>>,
  ) {
    this.profiles = new Map(Object.entries(profiles));
  }

  resolve(worker: Worker): AgentRuntime {
    const provider = this.profiles.get(worker.runtimeProfileId);
    if (!provider)
      throw new AutonomousExecutionError(
        "AUTONOMOUS_RUNTIME_PROFILE_UNKNOWN",
        "Worker runtime profile is not mapped to a provider",
        false,
      );
    return this.runtimes.resolve(provider);
  }
}

export class DefaultAutonomousPlanningPolicy implements AutonomousPlanningPolicy {
  requiresPlan(task: Task): boolean {
    const words = task.objective.trim().split(/\s+/).length;
    return words >= 12 || task.input !== undefined;
  }
}

function planContract(
  context: readonly AgentContextSection[],
): readonly AgentContextSection[] {
  const withoutOutput = context.filter(
    ({ name }) =>
      name
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_") !== "OUTPUT_CONTRACT",
  );
  return Object.freeze([
    ...withoutOutput,
    Object.freeze({
      name: "OUTPUT_CONTRACT",
      content: {
        purpose: "Return a bounded execution plan before acting",
        schema: {
          type: "object",
          required: ["summary", "steps"],
          properties: {
            summary: { type: "string" },
            steps: {
              type: "array",
              minItems: 2,
              maxItems: 50,
              items: {
                type: "object",
                required: ["title", "objective"],
                properties: {
                  title: { type: "string" },
                  objective: { type: "string" },
                },
              },
            },
          },
        },
      },
    }),
  ]);
}

export class RuntimeAutonomousPlanner implements AutonomousPlanner {
  async plan(request: AutonomousPlannerRequest) {
    const run = await request.runtime.startTask({
      task: {
        taskId: request.task.id,
        workerId: request.worker.id,
        title: `Plan: ${request.task.title}`,
        objective: `Produce a safe, ordered execution plan for: ${request.task.objective}`,
        ...(request.task.input === undefined
          ? {}
          : { input: request.task.input }),
      },
      runtimeProfileId: request.worker.runtimeProfileId,
      context: planContract(request.context),
      signal: request.signal,
    });
    if (run.status !== "completed")
      throw new AutonomousExecutionError(
        run.error?.code ?? "AUTONOMOUS_PLAN_FAILED",
        "Agent runtime did not produce an execution plan",
        run.error?.retryable ?? false,
      );
    const output = run.output;
    if (output === null || Array.isArray(output) || typeof output !== "object")
      throw new AutonomousExecutionError(
        "AUTONOMOUS_PLAN_INVALID",
        "Agent runtime returned an invalid execution plan",
        false,
      );
    const record = output as Readonly<Record<string, JsonValue>>;
    if (typeof record.summary !== "string" || !Array.isArray(record.steps))
      throw new AutonomousExecutionError(
        "AUTONOMOUS_PLAN_INVALID",
        "Agent runtime returned an invalid execution plan",
        false,
      );
    const steps = record.steps.map((value: JsonValue) => {
      if (value === null || Array.isArray(value) || typeof value !== "object")
        throw new AutonomousExecutionError(
          "AUTONOMOUS_PLAN_INVALID",
          "Agent runtime returned an invalid execution plan step",
          false,
        );
      const step = value as Readonly<Record<string, JsonValue>>;
      if (typeof step.title !== "string" || typeof step.objective !== "string")
        throw new AutonomousExecutionError(
          "AUTONOMOUS_PLAN_INVALID",
          "Agent runtime returned an invalid execution plan step",
          false,
        );
      return Object.freeze({ title: step.title, objective: step.objective });
    });
    return Object.freeze({
      summary: record.summary,
      steps: Object.freeze(steps),
    });
  }
}

function jsonValid(
  value: JsonValue,
  seen: WeakSet<object>,
  depth: number,
): boolean {
  if (depth > 100) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (seen.has(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (
    !Array.isArray(value) &&
    prototype !== Object.prototype &&
    prototype !== null
  )
    return false;
  seen.add(value);
  const valid = Array.isArray(value)
    ? value.every((child) => jsonValid(child, seen, depth + 1))
    : Object.values(value).every((child) => jsonValid(child, seen, depth + 1));
  seen.delete(value);
  return valid;
}

export class JsonAutonomousOutputValidator implements AutonomousOutputValidator {
  constructor(private readonly maxBytes = 1_048_576) {
    if (
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 10_485_760
    )
      throw new AutonomousExecutionError(
        "AUTONOMOUS_OUTPUT_LIMIT_INVALID",
        "Autonomous output size limit is invalid",
        false,
      );
  }

  async validate(
    _task: Task,
    output: JsonValue | undefined,
  ): Promise<AutonomousOutputValidation> {
    if (output === undefined)
      return Object.freeze({
        valid: false,
        message: "Agent output is missing",
      });
    if (!jsonValid(output, new WeakSet(), 0))
      return Object.freeze({
        valid: false,
        message: "Agent output is invalid JSON",
      });
    const encoded = JSON.stringify(output);
    return Buffer.byteLength(encoded) <= this.maxBytes
      ? Object.freeze({ valid: true })
      : Object.freeze({
          valid: false,
          message: "Agent output exceeds the size limit",
        });
  }
}
