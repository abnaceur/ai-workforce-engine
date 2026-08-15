import { isAbsolute, resolve } from "node:path";
import type {
  ApprovalMode,
  ModelReasoningEffort,
  SandboxMode,
  WebSearchMode,
} from "@openai/codex-sdk";

export type CodexAuthMode = "api-key" | "host";

export interface CodexAdapterConfig {
  readonly environment: "development" | "test" | "production";
  readonly model: string;
  readonly runtimeProfileIds: readonly string[];
  readonly workingDirectory: string;
  readonly sandboxMode: Exclude<SandboxMode, "danger-full-access">;
  readonly approvalPolicy: Extract<ApprovalMode, "never">;
  readonly reasoningEffort: ModelReasoningEffort;
  readonly networkAccessEnabled: boolean;
  readonly webSearchMode: WebSearchMode;
  readonly authMode: CodexAuthMode;
  readonly apiKey?: string;
  readonly baseUrl?: string;
  readonly maxSectionBytes: number;
  readonly maxContextBytes: number;
}

export type CodexConfigurationEnvironment = Readonly<
  Record<string, string | undefined>
>;

export interface CodexConfigIssue {
  readonly key: string;
  readonly message: string;
}

export interface SafeCodexConfigSummary {
  readonly environment: CodexAdapterConfig["environment"];
  readonly model: string;
  readonly runtimeProfileIds: readonly string[];
  readonly workingDirectory: string;
  readonly sandboxMode: CodexAdapterConfig["sandboxMode"];
  readonly approvalPolicy: "never";
  readonly reasoningEffort: ModelReasoningEffort;
  readonly networkAccessEnabled: boolean;
  readonly webSearchMode: WebSearchMode;
  readonly authMode: CodexAuthMode;
  readonly apiKeyConfigured: boolean;
  readonly customBaseUrlConfigured: boolean;
  readonly maxSectionBytes: number;
  readonly maxContextBytes: number;
}

export class CodexConfigValidationError extends Error {
  readonly issues: readonly CodexConfigIssue[];

  constructor(issues: readonly CodexConfigIssue[]) {
    super(
      `Invalid Codex configuration: ${issues
        .map((issue) => `${issue.key} ${issue.message}`)
        .join(", ")}`,
    );
    this.name = "CodexConfigValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

const ENVIRONMENTS = ["development", "test", "production"] as const;
const SANDBOX_MODES = ["read-only", "workspace-write"] as const;
const REASONING_EFFORTS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;
const WEB_SEARCH_MODES = ["disabled", "cached", "live"] as const;
const AUTH_MODES = ["api-key", "host"] as const;
const PROFILE_ID = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

function enumValue<const Values extends readonly string[]>(
  key: string,
  raw: string | undefined,
  values: Values,
  fallback: Values[number],
  issues: CodexConfigIssue[],
): Values[number] {
  const value = raw ?? fallback;
  if (!values.includes(value as Values[number])) {
    issues.push({ key, message: `must be one of ${values.join(", ")}` });
    return fallback;
  }
  return value as Values[number];
}

function booleanValue(
  key: string,
  raw: string | undefined,
  fallback: boolean,
  issues: CodexConfigIssue[],
): boolean {
  if (raw === undefined) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  issues.push({ key, message: "must be true or false" });
  return fallback;
}

function positiveInteger(
  key: string,
  raw: string | undefined,
  fallback: number,
  issues: CodexConfigIssue[],
): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    issues.push({ key, message: "must be a positive integer" });
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    issues.push({ key, message: "must be a positive integer" });
    return fallback;
  }
  return value;
}

function parseProfiles(
  raw: string | undefined,
  issues: CodexConfigIssue[],
): readonly string[] {
  const profiles = (raw ?? "codex-default")
    .split(",")
    .map((profile) => profile.trim())
    .filter(Boolean);
  if (
    profiles.length === 0 ||
    profiles.some((profile) => !PROFILE_ID.test(profile)) ||
    new Set(profiles).size !== profiles.length
  )
    issues.push({
      key: "CODEX_RUNTIME_PROFILES",
      message: "must contain unique comma-separated profile identifiers",
    });
  return Object.freeze([...profiles]);
}

function parseBaseUrl(
  raw: string | undefined,
  environment: CodexAdapterConfig["environment"],
  issues: CodexConfigIssue[],
): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(environment !== "production" && local))
      issues.push({
        key: "CODEX_BASE_URL",
        message: "must use HTTPS (local HTTP is allowed outside production)",
      });
    if (url.username || url.password)
      issues.push({
        key: "CODEX_BASE_URL",
        message: "must not contain embedded credentials",
      });
    if (url.search || url.hash)
      issues.push({
        key: "CODEX_BASE_URL",
        message: "must not contain query parameters or fragments",
      });
    return url.toString().replace(/\/$/, "");
  } catch {
    issues.push({ key: "CODEX_BASE_URL", message: "must be a valid URL" });
    return undefined;
  }
}

export function loadCodexAdapterConfig(
  source: CodexConfigurationEnvironment = process.env,
  defaultWorkingDirectory = process.cwd(),
): CodexAdapterConfig {
  const issues: CodexConfigIssue[] = [];
  const environment = enumValue(
    "NODE_ENV",
    source.NODE_ENV,
    ENVIRONMENTS,
    "development",
    issues,
  );
  const model = source.CODEX_MODEL?.trim();
  if (!model || model.length > 100)
    issues.push({
      key: "CODEX_MODEL",
      message: "is required and must be at most 100 characters",
    });
  const runtimeProfileIds = parseProfiles(
    source.CODEX_RUNTIME_PROFILES,
    issues,
  );
  const rawWorkingDirectory =
    source.CODEX_WORKING_DIRECTORY?.trim() || defaultWorkingDirectory;
  const workingDirectory = isAbsolute(rawWorkingDirectory)
    ? rawWorkingDirectory
    : resolve(defaultWorkingDirectory, rawWorkingDirectory);
  const sandboxMode = enumValue(
    "CODEX_SANDBOX_MODE",
    source.CODEX_SANDBOX_MODE,
    SANDBOX_MODES,
    "workspace-write",
    issues,
  );
  const reasoningEffort = enumValue(
    "CODEX_REASONING_EFFORT",
    source.CODEX_REASONING_EFFORT,
    REASONING_EFFORTS,
    "medium",
    issues,
  );
  const networkAccessEnabled = booleanValue(
    "CODEX_NETWORK_ACCESS",
    source.CODEX_NETWORK_ACCESS,
    false,
    issues,
  );
  const webSearchMode = enumValue(
    "CODEX_WEB_SEARCH_MODE",
    source.CODEX_WEB_SEARCH_MODE,
    WEB_SEARCH_MODES,
    "disabled",
    issues,
  );
  const authMode = enumValue(
    "CODEX_AUTH_MODE",
    source.CODEX_AUTH_MODE,
    AUTH_MODES,
    environment === "production" ? "api-key" : "host",
    issues,
  );
  const apiKey = source.CODEX_API_KEY?.trim();
  if (authMode === "api-key" && !apiKey)
    issues.push({
      key: "CODEX_API_KEY",
      message: "is required when CODEX_AUTH_MODE=api-key",
    });
  if (authMode === "host" && apiKey)
    issues.push({
      key: "CODEX_API_KEY",
      message: "must be omitted when CODEX_AUTH_MODE=host",
    });
  const baseUrl = parseBaseUrl(source.CODEX_BASE_URL, environment, issues);
  const maxSectionBytes = positiveInteger(
    "CODEX_MAX_SECTION_BYTES",
    source.CODEX_MAX_SECTION_BYTES,
    262_144,
    issues,
  );
  const maxContextBytes = positiveInteger(
    "CODEX_MAX_CONTEXT_BYTES",
    source.CODEX_MAX_CONTEXT_BYTES,
    1_048_576,
    issues,
  );
  if (maxContextBytes < maxSectionBytes)
    issues.push({
      key: "CODEX_MAX_CONTEXT_BYTES",
      message: "must be greater than or equal to CODEX_MAX_SECTION_BYTES",
    });

  if (issues.length > 0) throw new CodexConfigValidationError(issues);

  return Object.freeze({
    environment,
    model: model as string,
    runtimeProfileIds,
    workingDirectory,
    sandboxMode,
    approvalPolicy: "never",
    reasoningEffort,
    networkAccessEnabled,
    webSearchMode,
    authMode,
    ...(apiKey ? { apiKey } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    maxSectionBytes,
    maxContextBytes,
  });
}

export function getSafeCodexConfigSummary(
  config: CodexAdapterConfig,
): SafeCodexConfigSummary {
  return Object.freeze({
    environment: config.environment,
    model: config.model,
    runtimeProfileIds: config.runtimeProfileIds,
    workingDirectory: config.workingDirectory,
    sandboxMode: config.sandboxMode,
    approvalPolicy: config.approvalPolicy,
    reasoningEffort: config.reasoningEffort,
    networkAccessEnabled: config.networkAccessEnabled,
    webSearchMode: config.webSearchMode,
    authMode: config.authMode,
    apiKeyConfigured: config.apiKey !== undefined,
    customBaseUrlConfigured: config.baseUrl !== undefined,
    maxSectionBytes: config.maxSectionBytes,
    maxContextBytes: config.maxContextBytes,
  });
}
