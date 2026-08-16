import { AgentRuntimeRegistry, type AgentRuntime } from "@1122/agent-runtime";
import {
  DefaultAutonomousPlanningPolicy,
  JsonAutonomousOutputValidator,
  ProfileRuntimeResolver,
  RuntimeAutonomousPlanner,
} from "@1122/autonomy";
import type { Task } from "@1122/task-protocol";
import type { Worker } from "@1122/worker-protocol";
import { describe, expect, it } from "vitest";

const worker: Worker = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "mounir",
  name: "Mounir",
  role: "Digital Marketing Agent",
  domainId: "11111111-1111-4111-8111-111111111111",
  runtimeProfileId: "codex-default",
  status: "idle",
  createdAt: new Date(),
  updatedAt: new Date(),
};

function runtime(output: unknown): AgentRuntime {
  return {
    descriptor: { provider: "test-agent", version: "1", capabilities: [] },
    async startTask(request) {
      return {
        id: "agent-run",
        provider: "test-agent",
        taskId: request.task.taskId,
        workerId: request.task.workerId,
        status: "completed",
        startedAt: new Date(),
        finishedAt: new Date(),
        output: output as never,
      };
    },
    async continueTask() {
      throw new Error("not used");
    },
    async cancel() {},
  };
}

describe("autonomous execution defaults", () => {
  it("maps versioned worker profiles and identifies non-trivial tasks", () => {
    const registry = new AgentRuntimeRegistry();
    const agent = runtime("done");
    registry.register(agent);
    expect(
      new ProfileRuntimeResolver(registry, {
        "codex-default": "test-agent",
      }).resolve(worker).descriptor,
    ).toEqual(agent.descriptor);
    const policy = new DefaultAutonomousPlanningPolicy();
    const task = (objective: string, input?: Task["input"]): Task => ({
      id: "33333333-3333-4333-8333-333333333333",
      workerId: worker.id,
      title: "Work",
      objective,
      ...(input === undefined ? {} : { input }),
      priority: 50,
      status: "queued",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect(policy.requiresPlan(task("Answer one question"))).toBe(false);
    expect(
      policy.requiresPlan(
        task(
          "Research sources, evaluate them, create a brief, validate it, and prepare a final campaign",
        ),
      ),
    ).toBe(true);
    expect(policy.requiresPlan(task("Process input", { target: 3 }))).toBe(
      true,
    );
  });

  it("uses the runtime for a structured plan and validates bounded JSON output", async () => {
    const planner = new RuntimeAutonomousPlanner();
    await expect(
      planner.plan({
        worker,
        task: {
          id: "33333333-3333-4333-8333-333333333333",
          workerId: worker.id,
          title: "Research",
          objective: "Research and prepare a campaign",
          priority: 50,
          status: "queued",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        taskRunId: "44444444-4444-4444-8444-444444444444",
        runtime: runtime({
          summary: "Research then draft",
          steps: [
            { title: "Research", objective: "Collect sources" },
            { title: "Draft", objective: "Prepare output" },
          ],
        }),
        context: [
          { name: "WORKER", content: {} },
          { name: "OUTPUT_CONTRACT", content: { existing: true } },
        ],
        signal: new AbortController().signal,
      }),
    ).resolves.toMatchObject({
      summary: "Research then draft",
      steps: [{ title: "Research" }, { title: "Draft" }],
    });
    const validator = new JsonAutonomousOutputValidator(100);
    await expect(
      validator.validate({} as Task, { done: true }),
    ).resolves.toEqual({
      valid: true,
    });
    await expect(
      validator.validate({} as Task, undefined),
    ).resolves.toMatchObject({
      valid: false,
    });
    await expect(
      validator.validate({} as Task, new Date() as never),
    ).resolves.toMatchObject({ valid: false });
    expect(() => new JsonAutonomousOutputValidator(0)).toThrow();
  });
});
