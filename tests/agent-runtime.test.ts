import {
  AgentRunStateError,
  AgentRuntimeNotFoundError,
  AgentRuntimeRegistry,
  AgentRuntimeRegistryError,
  assertAgentRunCancellable,
  assertAgentRunContinuable,
  isTerminalAgentRun,
  type AgentRun,
  type AgentRuntime,
  type CancelAgentRunRequest,
  type ContinueAgentTaskRequest,
  type StartAgentTaskRequest,
} from "@1122/agent-runtime";
import { describe, expect, it } from "vitest";

class DeterministicRuntime implements AgentRuntime {
  readonly descriptor = {
    provider: "deterministic-test",
    version: "1.0.0",
    capabilities: ["structured-output"],
  } as const;
  readonly cancelled: string[] = [];

  async startTask(request: StartAgentTaskRequest): Promise<AgentRun> {
    return {
      id: "run-1",
      provider: this.descriptor.provider,
      taskId: request.task.taskId,
      workerId: request.task.workerId,
      status: "waiting",
      startedAt: new Date("2026-08-15T00:00:00.000Z"),
    };
  }

  async continueTask(request: ContinueAgentTaskRequest): Promise<AgentRun> {
    return {
      id: request.runId,
      provider: this.descriptor.provider,
      taskId: request.taskId,
      workerId: request.workerId,
      status: "completed",
      startedAt: new Date("2026-08-15T00:00:00.000Z"),
      finishedAt: new Date("2026-08-15T00:00:01.000Z"),
      output: request.continuation,
      usage: { quantities: { deterministic_steps: 1 } },
    };
  }

  async cancel(request: CancelAgentRunRequest): Promise<void> {
    this.cancelled.push(request.runId);
  }
}

function run(status: AgentRun["status"]): AgentRun {
  return {
    id: "run-1",
    provider: "deterministic-test",
    taskId: "task-1",
    workerId: "worker-1",
    status,
    startedAt: new Date("2026-08-15T00:00:00.000Z"),
  };
}

describe("AgentRuntime abstraction", () => {
  it("registers and resolves immutable provider descriptors", () => {
    const runtime = new DeterministicRuntime();
    const registry = new AgentRuntimeRegistry();
    registry.register(runtime);

    expect(registry.resolve("deterministic-test").descriptor).toEqual(
      runtime.descriptor,
    );
    expect(Object.isFrozen(registry.list())).toBe(true);
    expect(Object.isFrozen(registry.list()[0]?.capabilities)).toBe(true);
  });

  it("executes start, continuation, and cancellation through the contract", async () => {
    const runtime = new DeterministicRuntime();
    const registry = new AgentRuntimeRegistry();
    registry.register(runtime);
    const registered = registry.resolve("deterministic-test");
    const signal = new AbortController().signal;
    const started = await registered.startTask({
      task: {
        taskId: "task-1",
        workerId: "worker-1",
        title: "Research",
        objective: "Find verified sources",
      },
      runtimeProfileId: "deterministic",
      context: [{ name: "DOMAIN", content: { name: "Research" } }],
      signal,
    });
    expect(started.status).toBe("waiting");

    const completed = await registered.continueTask({
      runId: started.id,
      taskId: started.taskId,
      workerId: started.workerId,
      runtimeProfileId: "deterministic",
      continuation: { approved: true },
      signal,
    });
    expect(completed).toMatchObject({
      status: "completed",
      output: { approved: true },
      usage: { quantities: { deterministic_steps: 1 } },
    });
    await registered.cancel({ runId: "run-2", reason: "operator request" });
    expect(runtime.cancelled).toEqual(["run-2"]);
  });

  it("rejects duplicate, malformed, and missing providers", () => {
    const registry = new AgentRuntimeRegistry();
    const runtime = new DeterministicRuntime();
    registry.register(runtime);
    expect(() => registry.register(runtime)).toThrowError(
      AgentRuntimeRegistryError,
    );
    expect(() => registry.resolve("missing")).toThrowError(
      AgentRuntimeNotFoundError,
    );
    expect(() =>
      new AgentRuntimeRegistry().register({
        descriptor: { ...runtime.descriptor, provider: "Not Valid" },
        startTask: runtime.startTask.bind(runtime),
        continueTask: runtime.continueTask.bind(runtime),
        cancel: runtime.cancel.bind(runtime),
      }),
    ).toThrowError(AgentRuntimeRegistryError);
  });

  it("guards continuation and cancellation by canonical run status", () => {
    expect(() => assertAgentRunContinuable(run("waiting"))).not.toThrow();
    expect(() => assertAgentRunCancellable(run("running"))).not.toThrow();
    expect(() => assertAgentRunContinuable(run("running"))).toThrowError(
      AgentRunStateError,
    );
    expect(() => assertAgentRunCancellable(run("completed"))).toThrowError(
      AgentRunStateError,
    );
    expect(isTerminalAgentRun(run("failed"))).toBe(true);
    expect(isTerminalAgentRun(run("cancelled"))).toBe(true);
    expect(isTerminalAgentRun(run("waiting"))).toBe(false);
  });
});
