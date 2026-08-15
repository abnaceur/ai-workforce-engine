import { randomUUID } from "node:crypto";
import type {
  AgentRun,
  AgentRunError,
  AgentToolCall,
  AgentToolCallStatus,
  AgentRuntime,
  CancelAgentRunRequest,
  ContinueAgentTaskRequest,
  JsonValue,
  StartAgentTaskRequest,
} from "@1122/agent-runtime";
import {
  createDomainEvent,
  InMemoryEventBus,
  type EventBus,
} from "@1122/events";
import type { ThreadEvent, ThreadItem, Usage } from "@openai/codex-sdk";
import type { CodexAdapterConfig } from "./config.js";
import type {
  CodexClientTransport,
  CodexThreadTransport,
} from "./contracts.js";
import {
  prepareCodexContinuationInput,
  prepareCodexStartInput,
} from "./context.js";
import { CodexSdkClient } from "./sdk-client.js";

type Clock = () => Date;

interface ToolCallState {
  readonly id: string;
  readonly name: string;
  readonly startedAt: Date;
  status: AgentToolCallStatus;
  finishedAt?: Date;
}

export interface CodexAgentRuntimeOptions {
  readonly config: CodexAdapterConfig;
  readonly client?: CodexClientTransport;
  readonly eventBus?: EventBus;
  readonly clock?: Clock;
  readonly idFactory?: () => string;
}

export class CodexRunNotActiveError extends Error {
  constructor(runId: string) {
    super(`Codex run ${runId} is not active`);
    this.name = "CodexRunNotActiveError";
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

function classifyError(error: unknown): AgentRunError {
  if (!(error instanceof Error))
    return { code: "CODEX_UNKNOWN", category: "PROVIDER", retryable: false };
  const message = error.message.toLowerCase();
  if (/unauthorized|authentication|api key|401|403/.test(message))
    return { code: "CODEX_AUTH", category: "AUTH", retryable: false };
  if (/timeout|timed out|network|econn|enotfound|429|rate limit/.test(message))
    return { code: "CODEX_NETWORK", category: "NETWORK", retryable: true };
  if (/spawn|exited with|not found|enoent/.test(message))
    return {
      code: "CODEX_EXECUTION",
      category: "PROVIDER",
      retryable: true,
    };
  return { code: "CODEX_PROVIDER", category: "PROVIDER", retryable: false };
}

function parseOutput(value: string): JsonValue {
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    return value;
  }
}

function usageRecord(
  usage: Usage | undefined,
  config: CodexAdapterConfig,
  runtimeProfileId: string,
): AgentRun["usage"] {
  if (!usage) return undefined;
  return Object.freeze({
    quantities: Object.freeze({
      input_tokens: usage.input_tokens,
      cached_input_tokens: usage.cached_input_tokens,
      cache_write_input_tokens: usage.cache_write_input_tokens,
      output_tokens: usage.output_tokens,
      reasoning_output_tokens: usage.reasoning_output_tokens,
    }),
    metadata: Object.freeze({
      model: config.model,
      runtimeProfileId,
    }),
  });
}

function toolName(item: ThreadItem): string | undefined {
  switch (item.type) {
    case "command_execution":
      return "shell.execute";
    case "file_change":
      return "filesystem.patch";
    case "mcp_tool_call":
      return `mcp.${item.server}.${item.tool}`;
    case "web_search":
      return "web.search";
    default:
      return undefined;
  }
}

function itemFailed(item: ThreadItem): boolean {
  if (item.type === "command_execution" || item.type === "mcp_tool_call")
    return item.status === "failed";
  if (item.type === "file_change") return item.status === "failed";
  return item.type === "error";
}

function immutableToolCalls(
  calls: ReadonlyMap<string, ToolCallState>,
): readonly AgentToolCall[] {
  return Object.freeze(
    [...calls.values()].map((call) =>
      Object.freeze({
        id: call.id,
        name: call.name,
        status: call.status,
        startedAt: call.startedAt,
        ...(call.finishedAt ? { finishedAt: call.finishedAt } : {}),
      }),
    ),
  );
}

export class CodexAgentRuntime implements AgentRuntime {
  readonly descriptor = Object.freeze({
    provider: "codex",
    version: "1.0.0",
    capabilities: Object.freeze([
      "structured-context",
      "structured-output",
      "thread-resume",
      "tool-observation",
      "cancellation",
    ]),
  });

  private readonly config: CodexAdapterConfig;
  private readonly client: CodexClientTransport;
  private readonly eventBus: EventBus;
  private readonly clock: Clock;
  private readonly idFactory: () => string;
  private readonly activeRuns = new Map<string, AbortController>();

  constructor(options: CodexAgentRuntimeOptions) {
    this.config = options.config;
    this.client = options.client ?? new CodexSdkClient(options.config);
    this.eventBus = options.eventBus ?? new InMemoryEventBus();
    this.clock = options.clock ?? (() => new Date());
    this.idFactory = options.idFactory ?? randomUUID;
  }

  async startTask(request: StartAgentTaskRequest): Promise<AgentRun> {
    const prepared = prepareCodexStartInput(request, this.config);
    const thread = this.client.startThread(this.threadOptions());
    return this.executeTurn({
      thread,
      input: prepared.input,
      outputSchema: prepared.outputSchema,
      taskId: request.task.taskId,
      workerId: request.task.workerId,
      runtimeProfileId: request.runtimeProfileId,
      signal: request.signal,
    });
  }

  async continueTask(request: ContinueAgentTaskRequest): Promise<AgentRun> {
    const input = prepareCodexContinuationInput(request, this.config);
    const thread = this.client.resumeThread(request.runId, this.threadOptions());
    return this.executeTurn({
      thread,
      input,
      taskId: request.taskId,
      workerId: request.workerId,
      runtimeProfileId: request.runtimeProfileId,
      signal: request.signal,
    });
  }

  async cancel(request: CancelAgentRunRequest): Promise<void> {
    const controller = this.activeRuns.get(request.runId);
    if (!controller) throw new CodexRunNotActiveError(request.runId);
    controller.abort(request.reason);
  }

  private threadOptions() {
    return {
      model: this.config.model,
      sandboxMode: this.config.sandboxMode,
      workingDirectory: this.config.workingDirectory,
      skipGitRepoCheck: false,
      modelReasoningEffort: this.config.reasoningEffort,
      networkAccessEnabled: this.config.networkAccessEnabled,
      webSearchMode: this.config.webSearchMode,
      approvalPolicy: this.config.approvalPolicy,
    } as const;
  }

  private async executeTurn(options: {
    readonly thread: CodexThreadTransport;
    readonly input: Parameters<CodexThreadTransport["runStreamed"]>[0];
    readonly outputSchema?: Readonly<Record<string, JsonValue>>;
    readonly taskId: string;
    readonly workerId: string;
    readonly runtimeProfileId: string;
    readonly signal: AbortSignal;
  }): Promise<AgentRun> {
    const startedAt = this.clock();
    const controller = new AbortController();
    const abort = (): void => controller.abort(options.signal.reason);
    if (options.signal.aborted) abort();
    else options.signal.addEventListener("abort", abort, { once: true });
    let runId = options.thread.id ?? `codex-local-${this.idFactory()}`;
    let registeredRunId: string | undefined;
    let finalResponse = "";
    let usage: Usage | undefined;
    let completed = false;
    let failure: AgentRunError | undefined;
    const toolCalls = new Map<string, ToolCallState>();

    try {
      const streamed = await options.thread.runStreamed(options.input, {
        ...(options.outputSchema ? { outputSchema: options.outputSchema } : {}),
        signal: controller.signal,
      });
      for await (const event of streamed.events) {
        if (event.type === "thread.started") {
          runId = event.thread_id;
          registeredRunId = runId;
          this.activeRuns.set(runId, controller);
          await this.eventBus.publish(
            createDomainEvent({
              type: "agent.thinking",
              subject: { kind: "task", id: options.taskId },
              correlation: {
                workerId: options.workerId,
                taskId: options.taskId,
                runId,
              },
              data: {
                workerId: options.workerId,
                taskId: options.taskId,
                runId,
              },
            }),
          );
          continue;
        }
        await this.captureEvent(event, {
          runId,
          taskId: options.taskId,
          workerId: options.workerId,
          toolCalls,
        });
        if (
          event.type === "item.completed" &&
          event.item.type === "agent_message"
        )
          finalResponse = event.item.text;
        if (event.type === "turn.completed") {
          usage = event.usage;
          completed = true;
        }
        if (event.type === "turn.failed") {
          failure = classifyError(new Error(event.error.message));
          break;
        }
        if (event.type === "error") {
          failure = classifyError(new Error(event.message));
          break;
        }
      }
      if (!completed && !failure && !controller.signal.aborted)
        failure = {
          code: "CODEX_INCOMPLETE_STREAM",
          category: "PROVIDER",
          retryable: true,
        };
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error))
        failure = classifyError(error);
    } finally {
      options.signal.removeEventListener("abort", abort);
      if (registeredRunId) this.activeRuns.delete(registeredRunId);
    }

    const finishedAt = this.clock();
    if (controller.signal.aborted) {
      for (const call of toolCalls.values()) {
        if (call.status === "started") {
          call.status = "cancelled";
          call.finishedAt = finishedAt;
        }
      }
      return Object.freeze({
        id: runId,
        provider: this.descriptor.provider,
        taskId: options.taskId,
        workerId: options.workerId,
        status: "cancelled",
        startedAt,
        finishedAt,
        toolCalls: immutableToolCalls(toolCalls),
      });
    }
    if (failure) {
      for (const call of toolCalls.values()) {
        if (call.status === "started") {
          call.status = "failed";
          call.finishedAt = finishedAt;
        }
      }
      return Object.freeze({
        id: runId,
        provider: this.descriptor.provider,
        taskId: options.taskId,
        workerId: options.workerId,
        status: "failed",
        startedAt,
        finishedAt,
        error: Object.freeze(failure),
        toolCalls: immutableToolCalls(toolCalls),
      });
    }
    return Object.freeze({
      id: runId,
      provider: this.descriptor.provider,
      taskId: options.taskId,
      workerId: options.workerId,
      status: "completed",
      startedAt,
      finishedAt,
      output: parseOutput(finalResponse),
      usage: usageRecord(usage, this.config, options.runtimeProfileId),
      toolCalls: immutableToolCalls(toolCalls),
    });
  }

  private async captureEvent(
    event: ThreadEvent,
    context: {
      readonly runId: string;
      readonly taskId: string;
      readonly workerId: string;
      readonly toolCalls: Map<string, ToolCallState>;
    },
  ): Promise<void> {
    if (event.type !== "item.started" && event.type !== "item.completed")
      return;
    const name = toolName(event.item);
    if (!name) return;
    let call = context.toolCalls.get(event.item.id);
    if (!call) {
      call = {
        id: event.item.id,
        name,
        status: "started",
        startedAt: this.clock(),
      };
      context.toolCalls.set(event.item.id, call);
      await this.eventBus.publish(
        createDomainEvent({
          type: "agent.tool.started",
          subject: { kind: "task", id: context.taskId },
          correlation: {
            workerId: context.workerId,
            taskId: context.taskId,
            runId: context.runId,
          },
          data: {
            workerId: context.workerId,
            taskId: context.taskId,
            runId: context.runId,
            toolName: name,
            toolCallId: event.item.id,
          },
        }),
      );
    }
    if (event.type !== "item.completed") return;
    call.status = itemFailed(event.item) ? "failed" : "completed";
    call.finishedAt = this.clock();
    await this.eventBus.publish(
      createDomainEvent({
        type: "agent.tool.completed",
        subject: { kind: "task", id: context.taskId },
        correlation: {
          workerId: context.workerId,
          taskId: context.taskId,
          runId: context.runId,
        },
        data: {
          workerId: context.workerId,
          taskId: context.taskId,
          runId: context.runId,
          toolName: name,
          toolCallId: event.item.id,
          success: call.status === "completed",
        },
      }),
    );
  }
}
