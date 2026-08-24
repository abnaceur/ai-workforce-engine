import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import type { AgentRuntime, JsonValue } from "@1122/agent-runtime";
import {
  CodexAgentRuntime,
  getSafeCodexConfigSummary,
  loadCodexAdapterConfig,
  type SafeCodexConfigSummary,
} from "@1122/codex-adapter";
import type {
  ConversationMessage,
  ConversationService,
} from "@1122/conversations";
import type {
  WorkerDetailView,
  WorkerDetailService,
} from "../worker-detail/worker-detail.service.js";

const execFileAsync = promisify(execFile);

export interface CodexChatConfiguration {
  readonly enabled: boolean;
  readonly model: string;
  readonly reasoningEffort: "minimal" | "low" | "medium" | "high" | "xhigh";
  readonly timeoutMs: number;
  readonly runtime: SafeCodexConfigSummary;
}

export interface CodexRuntimeStatus extends CodexChatConfiguration {
  readonly provider: "codex";
  readonly loggedIn: boolean;
  readonly authMethod: "chatgpt" | "api-key" | "unknown";
  readonly checkedAt: string;
  readonly ready: boolean;
  readonly message: string;
  readonly login: CodexLoginState;
  readonly models: readonly CodexModelOption[];
}

export interface CodexModelOption {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultReasoningEffort: string;
  readonly supportedReasoningEfforts: readonly string[];
}

export interface CodexLoginState {
  readonly running: boolean;
  readonly output: string;
  readonly exitCode?: number | null;
}

export interface CompletedConversationResponse {
  readonly outcome: "conversation_response";
  readonly responseStatus: "completed";
  readonly conversation: { readonly id: string };
  readonly message: ConversationMessage;
  readonly response: ConversationMessage;
  readonly runtime: {
    readonly provider: "codex";
    readonly model: string;
    readonly runId: string;
  };
}

export interface ConversationResponseRequest {
  readonly outcome: "conversation_response";
  readonly responseStatus: "requested";
  readonly conversation: { readonly id: string };
  readonly message: ConversationMessage;
}

export interface CodexChatOptions {
  readonly configuration: CodexChatConfiguration;
  readonly runtime: AgentRuntime;
}

export interface CodexChatRuntimeBundle {
  readonly configuration: CodexChatConfiguration;
  readonly runtime: AgentRuntime;
  readonly selectModel?: (model: string) => void;
}

export interface CodexModelStore {
  read(): string | undefined;
  write(model: string): void;
}

export interface CodexSettingsOptions {
  readonly catalogRunner?: (executable: string) => Promise<string>;
  readonly logoutRunner?: (executable: string) => Promise<void>;
  readonly modelStore?: CodexModelStore;
  readonly modelSelector?: (model: string) => void;
  readonly modelCacheMs?: number;
}

export class CodexSettingsError extends Error {
  constructor(
    readonly code:
      | "CODEX_LOGIN_IN_PROGRESS"
      | "CODEX_LOGOUT_FAILED"
      | "CODEX_MODEL_UNAVAILABLE"
      | "CODEX_MODEL_REASONING_UNSUPPORTED"
      | "CODEX_SETTINGS_WRITE_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "CodexSettingsError";
  }
}

export class FileCodexModelStore implements CodexModelStore {
  constructor(
    private readonly path = process.env.CODEX_SETTINGS_PATH ??
      resolve(process.cwd(), ".dev/codex-settings.json"),
  ) {}

  read(): string | undefined {
    try {
      const value = JSON.parse(readFileSync(this.path, "utf8")) as {
        model?: unknown;
      };
      return typeof value.model === "string" ? value.model : undefined;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === "ENOENT") return undefined;
      return undefined;
    }
  }

  write(model: string): void {
    const temporary = `${this.path}.${process.pid}.tmp`;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify({ model }, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    renameSync(temporary, this.path);
  }
}

export class CodexChatUnavailableError extends Error {
  constructor(
    readonly code:
      | "CODEX_DISABLED"
      | "CODEX_NOT_LOGGED_IN"
      | "CODEX_RESPONSE_FAILED",
  ) {
    super(
      code === "CODEX_DISABLED"
        ? "Codex chat is disabled"
        : code === "CODEX_NOT_LOGGED_IN"
          ? "Codex is not logged in. Open Settings and complete Codex login."
          : "Codex could not produce a chat response",
    );
    this.name = "CodexChatUnavailableError";
  }
}

export function createCodexChatConfiguration(
  source: Readonly<Record<string, string | undefined>> = process.env,
): CodexChatConfiguration {
  const enabled =
    source.NODE_ENV === "test"
      ? source.CODEX_CHAT_ENABLED === "true"
      : source.CODEX_CHAT_ENABLED !== "false";
  const model = source.CODEX_CHAT_MODEL?.trim() || "gpt-5.3-codex-spark";
  const effort = source.CODEX_CHAT_REASONING_EFFORT?.trim() || "low";
  if (!["minimal", "low", "medium", "high", "xhigh"].includes(effort))
    throw new Error(
      "CODEX_CHAT_REASONING_EFFORT must be minimal, low, medium, high, or xhigh",
    );
  if (model === "gpt-5.3-codex-spark" && effort === "minimal")
    throw new Error(
      "gpt-5.3-codex-spark does not support minimal reasoning; use low for its fastest supported responses",
    );
  const parsedTimeout = Number(source.CODEX_CHAT_TIMEOUT_MS ?? "120000");
  if (
    !Number.isSafeInteger(parsedTimeout) ||
    parsedTimeout < 1_000 ||
    parsedTimeout > 900_000
  )
    throw new Error("CODEX_CHAT_TIMEOUT_MS must be between 1000 and 900000");
  const runtimeConfig = loadCodexAdapterConfig({
    ...source,
    CODEX_MODEL: model,
    CODEX_REASONING_EFFORT: effort,
    CODEX_SANDBOX_MODE: "read-only",
    CODEX_NETWORK_ACCESS: "false",
    CODEX_WEB_SEARCH_MODE: "disabled",
    CODEX_AUTH_MODE: source.CODEX_AUTH_MODE ?? "host",
  });
  return Object.freeze({
    enabled,
    model,
    reasoningEffort: effort as CodexChatConfiguration["reasoningEffort"],
    timeoutMs: parsedTimeout,
    runtime: getSafeCodexConfigSummary(runtimeConfig),
  });
}

export function createCodexChatRuntime(
  source: Readonly<Record<string, string | undefined>> = process.env,
): CodexChatRuntimeBundle {
  const configuration = createCodexChatConfiguration(source);
  const runtimeConfig = loadCodexAdapterConfig({
    ...source,
    CODEX_MODEL: configuration.model,
    CODEX_REASONING_EFFORT: configuration.reasoningEffort,
    CODEX_SANDBOX_MODE: "read-only",
    CODEX_NETWORK_ACCESS: "false",
    CODEX_WEB_SEARCH_MODE: "disabled",
    CODEX_AUTH_MODE: source.CODEX_AUTH_MODE ?? "host",
  });
  let runtime = new CodexAgentRuntime({ config: runtimeConfig });
  return Object.freeze({
    configuration,
    runtime: Object.freeze({
      descriptor: runtime.descriptor,
      startTask: (request) => runtime.startTask(request),
      continueTask: (request) => runtime.continueTask(request),
      cancel: (request) => runtime.cancel(request),
    } satisfies AgentRuntime),
    selectModel: (model: string) => {
      runtime = new CodexAgentRuntime({
        config: Object.freeze({ ...runtimeConfig, model }),
      });
    },
  });
}

export class CodexSettingsService {
  private loginProcess: ChildProcess | undefined;
  private loginOutput = "";
  private loginExitCode: number | null | undefined;
  private authenticationCache:
    | { readonly output: string; readonly expiresAt: number }
    | undefined;
  private authenticationCheck: Promise<string> | undefined;
  private selectedModel: string;
  private modelCache:
    | {
        readonly models: readonly CodexModelOption[];
        readonly expiresAt: number;
      }
    | undefined;
  private modelCheck: Promise<readonly CodexModelOption[]> | undefined;
  private readonly catalogRunner: (executable: string) => Promise<string>;
  private readonly logoutRunner: (executable: string) => Promise<void>;
  private readonly modelStore: CodexModelStore | undefined;
  private readonly modelSelector: ((model: string) => void) | undefined;
  private readonly modelCacheMs: number;

  constructor(
    private readonly configuration: CodexChatConfiguration,
    private readonly executable = process.env.CODEX_CLI_PATH ?? "codex",
    private readonly statusRunner: (
      executable: string,
    ) => Promise<string> = runCodexLoginStatus,
    private readonly statusCacheMs = 30_000,
    options: CodexSettingsOptions = {},
  ) {
    this.catalogRunner = options.catalogRunner ?? runCodexModelCatalog;
    this.logoutRunner = options.logoutRunner ?? runCodexLogout;
    this.modelStore = options.modelStore;
    this.modelSelector = options.modelSelector;
    this.modelCacheMs = options.modelCacheMs ?? 5 * 60_000;
    this.selectedModel = this.modelStore?.read()?.trim() || configuration.model;
    this.modelSelector?.(this.selectedModel);
  }

  get model(): string {
    return this.selectedModel;
  }

  async status(): Promise<CodexRuntimeStatus> {
    const [output, models] = await Promise.all([
      this.authenticationOutput(),
      this.availableModels(),
    ]);
    const chatgpt = /logged in using chatgpt/iu.test(output);
    const apiKey = /logged in using api key/iu.test(output);
    const loggedIn = chatgpt || apiKey;
    return Object.freeze({
      provider: "codex",
      ...this.configuration,
      model: this.selectedModel,
      runtime: Object.freeze({
        ...this.configuration.runtime,
        model: this.selectedModel,
      }),
      loggedIn,
      authMethod: chatgpt ? "chatgpt" : apiKey ? "api-key" : "unknown",
      checkedAt: new Date().toISOString(),
      ready: this.configuration.enabled && loggedIn,
      message: !this.configuration.enabled
        ? "Codex chat is disabled by CODEX_CHAT_ENABLED=false."
        : loggedIn
          ? "Codex is ready to answer worker conversations."
          : "Run `codex login` on the API host, then refresh this status.",
      login: this.loginState(),
      models,
    });
  }

  startLogin(): CodexLoginState {
    if (this.loginProcess) return this.loginState();
    this.authenticationCache = undefined;
    this.loginOutput = "";
    this.loginExitCode = undefined;
    const child = spawn(this.executable, ["login", "--device-auth"], {
      cwd: "/tmp",
      env: codexEnvironment(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.loginProcess = child;
    const append = (chunk: Buffer): void => {
      this.loginOutput = `${this.loginOutput}${chunk.toString("utf8")}`.slice(
        -12_000,
      );
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    child.once("error", (error) => append(Buffer.from(error.message)));
    child.once("close", (code) => {
      this.loginExitCode = code;
      this.loginProcess = undefined;
      this.authenticationCache = undefined;
    });
    return this.loginState();
  }

  async logout(): Promise<CodexRuntimeStatus> {
    if (this.loginProcess)
      throw new CodexSettingsError(
        "CODEX_LOGIN_IN_PROGRESS",
        "Wait for the active Codex login flow to finish before logging out.",
      );
    try {
      await this.logoutRunner(this.executable);
    } catch {
      throw new CodexSettingsError(
        "CODEX_LOGOUT_FAILED",
        "Codex could not clear the saved CLI credentials.",
      );
    }
    this.authenticationCache = undefined;
    this.loginOutput = "";
    this.loginExitCode = undefined;
    return this.status();
  }

  async selectModel(model: string): Promise<CodexRuntimeStatus> {
    const normalized = model.trim();
    const available = await this.availableModels();
    const selected = available.find((item) => item.id === normalized);
    if (!selected)
      throw new CodexSettingsError(
        "CODEX_MODEL_UNAVAILABLE",
        "Choose a model currently offered by the installed Codex CLI.",
      );
    if (
      !selected.supportedReasoningEfforts.includes(
        this.configuration.reasoningEffort,
      )
    )
      throw new CodexSettingsError(
        "CODEX_MODEL_REASONING_UNSUPPORTED",
        `${selected.name} does not support the configured ${this.configuration.reasoningEffort} reasoning effort.`,
      );
    try {
      this.modelStore?.write(normalized);
      this.modelSelector?.(normalized);
    } catch {
      throw new CodexSettingsError(
        "CODEX_SETTINGS_WRITE_FAILED",
        "The selected Codex model could not be saved.",
      );
    }
    this.selectedModel = normalized;
    return this.status();
  }

  private loginState(): CodexLoginState {
    return Object.freeze({
      running: Boolean(this.loginProcess),
      output: sanitizeCodexLoginOutput(this.loginOutput),
      ...(this.loginProcess || this.loginExitCode === undefined
        ? {}
        : { exitCode: this.loginExitCode }),
    });
  }

  private async authenticationOutput(): Promise<string> {
    const now = Date.now();
    const cached = this.authenticationCache;
    if (cached && cached.expiresAt > now) return cached.output;
    if (!this.authenticationCheck) {
      this.authenticationCheck = this.statusRunner(this.executable)
        .then((output) => {
          this.authenticationCache = {
            output,
            expiresAt: Date.now() + this.statusCacheMs,
          };
          return output;
        })
        .finally(() => {
          this.authenticationCheck = undefined;
        });
    }
    return this.authenticationCheck;
  }

  private async availableModels(): Promise<readonly CodexModelOption[]> {
    const now = Date.now();
    const cached = this.modelCache;
    if (cached && cached.expiresAt > now) return cached.models;
    if (!this.modelCheck) {
      this.modelCheck = this.catalogRunner(this.executable)
        .then(parseCodexModelCatalog)
        .catch(() => [fallbackModel(this.selectedModel)])
        .then((models) => {
          const withSelected = models.some(
            (model) => model.id === this.selectedModel,
          )
            ? models
            : [fallbackModel(this.selectedModel), ...models];
          this.modelCache = {
            models: Object.freeze(withSelected),
            expiresAt: Date.now() + this.modelCacheMs,
          };
          return this.modelCache.models;
        })
        .finally(() => {
          this.modelCheck = undefined;
        });
    }
    return this.modelCheck;
  }
}

export function createCodexSettingsService(
  runtime: CodexChatRuntimeBundle,
): CodexSettingsService {
  return new CodexSettingsService(
    runtime.configuration,
    process.env.CODEX_CLI_PATH ?? "codex",
    runCodexLoginStatus,
    30_000,
    {
      modelStore: new FileCodexModelStore(),
      ...(runtime.selectModel ? { modelSelector: runtime.selectModel } : {}),
    },
  );
}

async function runCodexLoginStatus(executable: string): Promise<string> {
  try {
    const result = await execFileAsync(executable, ["login", "status"], {
      cwd: "/tmp",
      env: codexEnvironment(),
      timeout: 30_000,
      maxBuffer: 256_000,
    });
    return `${result.stdout}\n${result.stderr}`;
  } catch (error) {
    const result = error as { stdout?: unknown; stderr?: unknown };
    return [result.stdout, result.stderr]
      .filter((item): item is string => typeof item === "string")
      .join("\n");
  }
}

async function runCodexLogout(executable: string): Promise<void> {
  await execFileAsync(executable, ["logout"], {
    cwd: "/tmp",
    env: codexEnvironment(),
    timeout: 30_000,
    maxBuffer: 256_000,
  });
}

async function runCodexModelCatalog(executable: string): Promise<string> {
  const result = await execFileAsync(executable, ["debug", "models"], {
    cwd: "/tmp",
    env: codexEnvironment(),
    timeout: 30_000,
    maxBuffer: 5_000_000,
  });
  return result.stdout;
}

function fallbackModel(id: string): CodexModelOption {
  return Object.freeze({
    id,
    name: id,
    description: "Configured Codex model",
    defaultReasoningEffort: "",
    supportedReasoningEfforts: Object.freeze([
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
    ]),
  });
}

function parseCodexModelCatalog(output: string): readonly CodexModelOption[] {
  const document = JSON.parse(output) as { models?: unknown };
  if (!Array.isArray(document.models)) throw new Error("Invalid model catalog");
  const models: CodexModelOption[] = [];
  for (const entry of document.models) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    if (
      item.visibility !== "list" ||
      typeof item.slug !== "string" ||
      !/^[a-z0-9][a-z0-9.-]{0,99}$/u.test(item.slug) ||
      typeof item.display_name !== "string" ||
      typeof item.description !== "string" ||
      typeof item.default_reasoning_level !== "string" ||
      !Array.isArray(item.supported_reasoning_levels)
    )
      continue;
    const efforts = item.supported_reasoning_levels.flatMap((level) => {
      if (!level || typeof level !== "object" || Array.isArray(level))
        return [];
      const effort = (level as Record<string, unknown>).effort;
      return typeof effort === "string" ? [effort] : [];
    });
    models.push(
      Object.freeze({
        id: item.slug,
        name: item.display_name.slice(0, 100),
        description: item.description.slice(0, 500),
        defaultReasoningEffort: item.default_reasoning_level,
        supportedReasoningEfforts: Object.freeze(efforts),
      }),
    );
  }
  if (models.length === 0) throw new Error("Codex model catalog is empty");
  return Object.freeze(models);
}

export class CodexConversationResponder {
  private readonly conversationRuns = new Map<
    string,
    {
      readonly runId: string;
      readonly workerId: string;
      readonly runtimeProfileId: string;
    }
  >();

  constructor(
    private readonly details: WorkerDetailService,
    private readonly conversations: ConversationService,
    private readonly settings: CodexSettingsService,
    private readonly options: CodexChatOptions,
  ) {}

  get enabled(): boolean {
    return this.options.configuration.enabled;
  }

  async answer(
    workerId: string,
    request: ConversationResponseRequest,
    supplementalContext: JsonValue = {},
  ): Promise<CompletedConversationResponse> {
    if (!this.enabled) throw new CodexChatUnavailableError("CODEX_DISABLED");
    const status = await this.settings.status();
    if (!status.loggedIn)
      throw new CodexChatUnavailableError("CODEX_NOT_LOGGED_IN");
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort("chat timeout"),
      this.options.configuration.timeoutMs,
    );
    try {
      const active = this.conversationRuns.get(request.conversation.id);
      let run;
      if (active?.workerId === workerId) {
        run = await this.options.runtime.continueTask({
          runId: active.runId,
          taskId: request.message.id,
          workerId,
          runtimeProfileId: active.runtimeProfileId,
          continuation: {
            conversationId: request.conversation.id,
            message: request.message.content,
            supplementalContext,
            responseStyle: isVoiceContext(supplementalContext)
              ? "Answer naturally in one brief spoken sentence of at most 25 words."
              : "Answer naturally in one or two brief sentences unless detail was requested.",
          },
          signal: controller.signal,
        });
      } else {
        const [detail, conversation] = await Promise.all([
          this.details.get(workerId),
          this.conversations.context(workerId, request.conversation.id, 12),
        ]);
        run = await this.options.runtime.startTask({
          task: {
            taskId: request.message.id,
            workerId,
            title: `Conversation with ${detail.worker.name}`,
            objective: request.message.content,
            input: {
              conversationId: request.conversation.id,
              recentMessages: conversation.messages.map((message) => ({
                role: message.role,
                author: message.author.displayName,
                content: message.content,
              })),
              supplementalContext,
            },
          },
          runtimeProfileId: detail.worker.runtimeProfileId,
          context: chatContext(detail),
          signal: controller.signal,
        });
        if (run?.status === "completed")
          this.rememberConversationRun(
            request.conversation.id,
            workerId,
            detail.worker.runtimeProfileId,
            run.id,
          );
      }
      if (run?.status !== "completed")
        throw new CodexChatUnavailableError("CODEX_RESPONSE_FAILED");
      if (active?.workerId === workerId)
        this.rememberConversationRun(
          request.conversation.id,
          workerId,
          active.runtimeProfileId,
          run.id,
        );
      const content = responseText(run.output);
      const response = await this.conversations.addMessage(
        workerId,
        request.conversation.id,
        {
          authorType: "worker",
          authorId: workerId,
          role: "assistant",
          content,
        },
      );
      return Object.freeze({
        outcome: "conversation_response",
        responseStatus: "completed",
        conversation: request.conversation,
        message: request.message,
        response,
        runtime: Object.freeze({
          provider: "codex",
          model: status.model,
          runId: run.id,
        }),
      });
    } catch (error) {
      this.conversationRuns.delete(request.conversation.id);
      if (error instanceof CodexChatUnavailableError) throw error;
      throw new CodexChatUnavailableError("CODEX_RESPONSE_FAILED");
    } finally {
      clearTimeout(timer);
    }
  }

  private rememberConversationRun(
    conversationId: string,
    workerId: string,
    runtimeProfileId: string,
    runId: string,
  ): void {
    this.conversationRuns.delete(conversationId);
    this.conversationRuns.set(conversationId, {
      runId,
      workerId,
      runtimeProfileId,
    });
    while (this.conversationRuns.size > 100) {
      const oldest = this.conversationRuns.keys().next().value as
        | string
        | undefined;
      if (!oldest) break;
      this.conversationRuns.delete(oldest);
    }
  }
}

function isVoiceContext(value: JsonValue): boolean {
  return (
    value !== null &&
    !Array.isArray(value) &&
    typeof value === "object" &&
    (value as Readonly<Record<string, JsonValue>>).channel === "voice"
  );
}

function chatContext(detail: WorkerDetailView) {
  const languageRule =
    detail.worker.languageCode === "ar-AE"
      ? "Reply in natural Emirati Arabic (UAE dialect) using Arabic script. Keep the dialect professional and avoid exaggerated slang or stereotypes."
      : detail.worker.languageCode === "ar"
        ? "Reply in clear Modern Standard Arabic using Arabic script."
        : "Reply in English.";
  return Object.freeze([
    {
      name: "WORKER",
      content: {
        id: detail.worker.id,
        name: detail.worker.name,
        role: detail.worker.role,
        description: detail.worker.description ?? "",
        status: detail.worker.status,
        languageCode: detail.worker.languageCode ?? "en",
      },
    },
    {
      name: "DOMAIN",
      content: {
        name: detail.domain.name,
        description: detail.domain.description,
        objectives: detail.domain.objectives,
        responsibilities: detail.domain.responsibilities,
      },
    },
    {
      name: "SKILLS",
      content: detail.skills.map((skill) => ({
        name: skill.name,
        description: skill.description,
      })),
    },
    {
      name: "MEMORY",
      content: detail.memory.slice(0, 8).map((memory) => ({
        class: memory.class,
        source: memory.source,
        content: memory.content,
        tags: memory.tags,
      })),
    },
    { name: "TOOLS", content: [] },
    {
      name: "CONSTRAINTS",
      content: {
        rules: [
          "Answer as the assigned worker in first person.",
          languageRule,
          "Answer only from the supplied conversation and workforce context.",
          "Do not use tools or claim that an action was performed.",
          "If evidence is missing, say so plainly.",
          "Keep ordinary chat answers to one or two brief, natural spoken sentences unless the operator explicitly asks for detail.",
          ...detail.domain.constraints,
          ...detail.domain.policies,
        ],
      },
    },
    {
      name: "OUTPUT_CONTRACT",
      content: {
        purpose: "Return the worker's spoken chat response",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["response"],
          properties: {
            response: { type: "string", minLength: 1, maxLength: 1500 },
          },
        },
      },
    },
  ] as const);
}

function responseText(output: JsonValue | undefined): string {
  if (output && !Array.isArray(output) && typeof output === "object") {
    const response = (output as Readonly<Record<string, JsonValue>>).response;
    if (typeof response === "string" && response.trim()) return response.trim();
  }
  if (typeof output === "string" && output.trim()) return output.trim();
  throw new CodexChatUnavailableError("CODEX_RESPONSE_FAILED");
}

function codexEnvironment(): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "HOME",
    "CODEX_HOME",
    "USER",
    "LOGNAME",
    "LANG",
    "LC_ALL",
    "TERM",
    "TMPDIR",
    "XDG_RUNTIME_DIR",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
  ];
  return Object.fromEntries(
    allowed.flatMap((key) =>
      process.env[key] === undefined ? [] : [[key, process.env[key]]],
    ),
  );
}

const ANSI_CONTROL_SEQUENCE = new RegExp(
  `${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`,
  "gu",
);

export function sanitizeCodexLoginOutput(value: string): string {
  return value
    .replace(ANSI_CONTROL_SEQUENCE, "")
    .replace(/\r\n?/gu, "\n")
    .replace(/sk-[A-Za-z0-9_-]{20,}/gu, "[redacted-api-key]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/giu, "$1[redacted-token]")
    .replace(/(api[_-]?key\s*[:=]\s*)[^\s,}]+/giu, "$1[redacted]");
}
