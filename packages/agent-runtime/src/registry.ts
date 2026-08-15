import type {
  AgentRun,
  AgentRunStatus,
  AgentRuntime,
  AgentRuntimeDescriptor,
} from "./contracts.js";

const IDENTIFIER = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const TERMINAL = new Set<AgentRunStatus>(["completed", "failed", "cancelled"]);

export class AgentRuntimeRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentRuntimeRegistryError";
  }
}

export class AgentRuntimeNotFoundError extends Error {
  constructor(provider: string) {
    super(`Agent runtime ${provider} is not registered`);
    this.name = "AgentRuntimeNotFoundError";
  }
}

export class AgentRunStateError extends Error {
  constructor(runId: string, status: AgentRunStatus, operation: string) {
    super(`Cannot ${operation} agent run ${runId} with status ${status}`);
    this.name = "AgentRunStateError";
  }
}

function frozenDescriptor(
  descriptor: AgentRuntimeDescriptor,
): AgentRuntimeDescriptor {
  return Object.freeze({
    provider: descriptor.provider,
    version: descriptor.version,
    capabilities: Object.freeze([...descriptor.capabilities]),
  });
}

export class AgentRuntimeRegistry {
  private readonly runtimes = new Map<string, AgentRuntime>();

  register(runtime: AgentRuntime): void {
    const { descriptor } = runtime;
    if (
      !IDENTIFIER.test(descriptor.provider) ||
      descriptor.provider.length > 100 ||
      !descriptor.version.trim() ||
      descriptor.version.length > 100 ||
      typeof runtime.startTask !== "function" ||
      typeof runtime.continueTask !== "function" ||
      typeof runtime.cancel !== "function"
    )
      throw new AgentRuntimeRegistryError("Agent runtime is invalid");
    if (
      descriptor.capabilities.some(
        (capability) => !IDENTIFIER.test(capability),
      ) ||
      new Set(descriptor.capabilities).size !== descriptor.capabilities.length
    )
      throw new AgentRuntimeRegistryError("Runtime capabilities are invalid");
    if (this.runtimes.has(descriptor.provider))
      throw new AgentRuntimeRegistryError(
        `Agent runtime ${descriptor.provider} is already registered`,
      );
    const registered: AgentRuntime = Object.freeze({
      descriptor: frozenDescriptor(descriptor),
      startTask: runtime.startTask.bind(runtime),
      continueTask: runtime.continueTask.bind(runtime),
      cancel: runtime.cancel.bind(runtime),
    });
    this.runtimes.set(descriptor.provider, registered);
  }

  resolve(provider: string): AgentRuntime {
    const runtime = this.runtimes.get(provider);
    if (!runtime) throw new AgentRuntimeNotFoundError(provider);
    return runtime;
  }

  list(): readonly AgentRuntimeDescriptor[] {
    return Object.freeze(
      [...this.runtimes.values()]
        .map(({ descriptor }) => descriptor)
        .sort((left, right) => left.provider.localeCompare(right.provider)),
    );
  }
}

export function isTerminalAgentRun(run: AgentRun): boolean {
  return TERMINAL.has(run.status);
}

export function assertAgentRunContinuable(run: AgentRun): void {
  if (run.status !== "waiting")
    throw new AgentRunStateError(run.id, run.status, "continue");
}

export function assertAgentRunCancellable(run: AgentRun): void {
  if (isTerminalAgentRun(run))
    throw new AgentRunStateError(run.id, run.status, "cancel");
}
