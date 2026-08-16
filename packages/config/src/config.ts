export const RUNTIME_ENVIRONMENTS = [
  "development",
  "test",
  "production",
] as const;
export const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const;

export type RuntimeEnvironment = (typeof RUNTIME_ENVIRONMENTS)[number];
export type LogLevel = (typeof LOG_LEVELS)[number];
export type ConfigurationEnvironment = Readonly<
  Record<string, string | undefined>
>;

export interface AppConfig {
  readonly environment: RuntimeEnvironment;
  readonly server: Readonly<{
    host: string;
    port: number;
  }>;
  readonly logging: Readonly<{
    level: LogLevel;
  }>;
  readonly skills: Readonly<{
    root: string;
  }>;
  readonly runtime: Readonly<{
    profileIds: readonly string[];
  }>;
  readonly speech: Readonly<{
    tts: Readonly<{
      providerId?: string;
      endpoint?: string;
      apiKey?: string;
      maxConcurrency: number;
      timeoutMs: number;
    }>;
    stt: Readonly<{
      providerId?: string;
      endpoint?: string;
      apiKey?: string;
      maxConcurrency: number;
      timeoutMs: number;
      maxAudioBytes: number;
    }>;
  }>;
  readonly security: Readonly<{
    internalSecret?: string;
  }>;
}

export interface ConfigIssue {
  readonly key: string;
  readonly message: string;
}

export class ConfigValidationError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(
      `Invalid configuration: ${issues.map((issue) => `${issue.key} ${issue.message}`).join(", ")}`,
    );
    this.name = "ConfigValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

export interface SafeConfigSummary {
  readonly environment: RuntimeEnvironment;
  readonly server: AppConfig["server"];
  readonly logging: AppConfig["logging"];
  readonly skills: AppConfig["skills"];
  readonly runtime: AppConfig["runtime"];
  readonly speech: Readonly<{
    tts: Readonly<{
      providerId?: string;
      endpointConfigured: boolean;
      apiKeyConfigured: boolean;
      maxConcurrency: number;
      timeoutMs: number;
    }>;
    stt: Readonly<{
      providerId?: string;
      endpointConfigured: boolean;
      apiKeyConfigured: boolean;
      maxConcurrency: number;
      timeoutMs: number;
      maxAudioBytes: number;
    }>;
  }>;
  readonly security: Readonly<{
    internalSecretConfigured: boolean;
  }>;
}

function parseEnvironment(
  value: string | undefined,
  issues: ConfigIssue[],
): RuntimeEnvironment | undefined {
  if (!value) {
    issues.push({ key: "NODE_ENV", message: "is required" });
    return undefined;
  }
  if (!RUNTIME_ENVIRONMENTS.includes(value as RuntimeEnvironment)) {
    issues.push({
      key: "NODE_ENV",
      message: `must be one of ${RUNTIME_ENVIRONMENTS.join(", ")}`,
    });
    return undefined;
  }
  return value as RuntimeEnvironment;
}

function parsePort(value: string | undefined, issues: ConfigIssue[]): number {
  if (value === undefined) return 1122;
  if (!/^\d+$/.test(value)) {
    issues.push({
      key: "WORKFORCE_PORT",
      message: "must be an integer between 1 and 65535",
    });
    return 1122;
  }
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    issues.push({
      key: "WORKFORCE_PORT",
      message: "must be an integer between 1 and 65535",
    });
    return 1122;
  }
  return port;
}

function parseHost(value: string | undefined, issues: ConfigIssue[]): string {
  if (value === undefined) return "127.0.0.1";
  if (!value.trim()) {
    issues.push({ key: "WORKFORCE_HOST", message: "must not be empty" });
    return "127.0.0.1";
  }
  return value;
}

function parseSkillsRoot(
  value: string | undefined,
  issues: ConfigIssue[],
): string {
  if (value === undefined) return "skills";
  if (!value.trim()) {
    issues.push({ key: "SKILLS_ROOT", message: "must not be empty" });
    return "skills";
  }
  return value;
}

function parseRuntimeProfiles(
  value: string | undefined,
  issues: ConfigIssue[],
): readonly string[] {
  const profiles = (value ?? "codex-default")
    .split(",")
    .map((profile) => profile.trim())
    .filter(Boolean);
  if (
    profiles.length === 0 ||
    profiles.length > 50 ||
    new Set(profiles).size !== profiles.length ||
    profiles.some(
      (profile) =>
        profile.length > 200 ||
        !/^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/.test(profile),
    )
  ) {
    issues.push({
      key: "CODEX_RUNTIME_PROFILES",
      message: "must be a unique comma-separated list of profile IDs",
    });
    return Object.freeze(["codex-default"]);
  }
  return Object.freeze(profiles);
}

function parseLogLevel(
  value: string | undefined,
  environment: RuntimeEnvironment | undefined,
  issues: ConfigIssue[],
): LogLevel {
  if (value === undefined)
    return environment === "test"
      ? "silent"
      : environment === "development"
        ? "debug"
        : "info";
  if (!LOG_LEVELS.includes(value as LogLevel)) {
    issues.push({
      key: "LOG_LEVEL",
      message: `must be one of ${LOG_LEVELS.join(", ")}`,
    });
    return "info";
  }
  return value as LogLevel;
}

function parseInternalSecret(
  value: string | undefined,
  environment: RuntimeEnvironment | undefined,
  issues: ConfigIssue[],
): string | undefined {
  if (!value) {
    if (environment === "production")
      issues.push({
        key: "WORKFORCE_INTERNAL_SECRET",
        message: "is required in production",
      });
    return undefined;
  }
  if (value.length < 32) {
    issues.push({
      key: "WORKFORCE_INTERNAL_SECRET",
      message: "must contain at least 32 characters",
    });
    return undefined;
  }
  return value;
}

function parseIntegerRange(
  key: string,
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  issues: ConfigIssue[],
): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) {
    issues.push({
      key,
      message: `must be an integer from ${minimum} to ${maximum}`,
    });
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    issues.push({
      key,
      message: `must be an integer from ${minimum} to ${maximum}`,
    });
    return fallback;
  }
  return parsed;
}

function parseTTSConfig(
  source: ConfigurationEnvironment,
  environment: RuntimeEnvironment | undefined,
  issues: ConfigIssue[],
): AppConfig["speech"]["tts"] {
  const providerId = source.TTS_PROVIDER?.trim();
  const endpointValue = source.TTS_ENDPOINT?.trim();
  const apiKey = source.TTS_API_KEY;
  const configured =
    providerId !== undefined ||
    endpointValue !== undefined ||
    apiKey !== undefined;
  if (
    configured &&
    (!providerId ||
      !/^[a-z0-9][a-z0-9._-]*$/i.test(providerId) ||
      providerId.length > 100)
  )
    issues.push({
      key: "TTS_PROVIDER",
      message: "must be a valid provider id when TTS is configured",
    });
  let endpoint: URL | undefined;
  if (configured) {
    try {
      endpoint = endpointValue ? new URL(endpointValue) : undefined;
    } catch {
      endpoint = undefined;
    }
    if (
      !endpoint ||
      !["http:", "https:"].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      issues.push({
        key: "TTS_ENDPOINT",
        message: "must be an absolute HTTP(S) URL without embedded credentials",
      });
    else if (environment === "production" && endpoint.protocol !== "https:")
      issues.push({
        key: "TTS_ENDPOINT",
        message: "must use HTTPS in production",
      });
  }
  if (
    apiKey !== undefined &&
    (!apiKey || apiKey.length < 16 || apiKey.length > 8_192)
  )
    issues.push({
      key: "TTS_API_KEY",
      message: "must contain between 16 and 8192 characters",
    });
  if (configured && environment === "production" && !apiKey)
    issues.push({
      key: "TTS_API_KEY",
      message: "is required for configured production TTS",
    });
  const maxConcurrency = parseIntegerRange(
    "TTS_MAX_CONCURRENCY",
    source.TTS_MAX_CONCURRENCY,
    1,
    1,
    32,
    issues,
  );
  const timeoutMs = parseIntegerRange(
    "TTS_TIMEOUT_MS",
    source.TTS_TIMEOUT_MS,
    120_000,
    1_000,
    900_000,
    issues,
  );
  return Object.freeze({
    ...(providerId ? { providerId } : {}),
    ...(endpoint ? { endpoint: endpoint.toString() } : {}),
    ...(apiKey ? { apiKey } : {}),
    maxConcurrency,
    timeoutMs,
  });
}

function parseSTTConfig(
  source: ConfigurationEnvironment,
  environment: RuntimeEnvironment | undefined,
  issues: ConfigIssue[],
): AppConfig["speech"]["stt"] {
  const providerId = source.STT_PROVIDER?.trim();
  const endpointValue = source.STT_ENDPOINT?.trim();
  const apiKey = source.STT_API_KEY;
  const configured =
    providerId !== undefined ||
    endpointValue !== undefined ||
    apiKey !== undefined;
  if (
    configured &&
    (!providerId ||
      !/^[a-z0-9][a-z0-9._-]*$/i.test(providerId) ||
      providerId.length > 100)
  )
    issues.push({
      key: "STT_PROVIDER",
      message: "must be a valid provider id when STT is configured",
    });
  let endpoint: URL | undefined;
  if (configured) {
    try {
      endpoint = endpointValue ? new URL(endpointValue) : undefined;
    } catch {
      endpoint = undefined;
    }
    if (
      !endpoint ||
      !["http:", "https:"].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      issues.push({
        key: "STT_ENDPOINT",
        message: "must be an absolute HTTP(S) URL without embedded credentials",
      });
    else if (environment === "production" && endpoint.protocol !== "https:")
      issues.push({
        key: "STT_ENDPOINT",
        message: "must use HTTPS in production",
      });
  }
  if (
    apiKey !== undefined &&
    (!apiKey || apiKey.length < 16 || apiKey.length > 8_192)
  )
    issues.push({
      key: "STT_API_KEY",
      message: "must contain between 16 and 8192 characters",
    });
  if (configured && environment === "production" && !apiKey)
    issues.push({
      key: "STT_API_KEY",
      message: "is required for configured production STT",
    });
  const maxConcurrency = parseIntegerRange(
    "STT_MAX_CONCURRENCY",
    source.STT_MAX_CONCURRENCY,
    2,
    1,
    32,
    issues,
  );
  const timeoutMs = parseIntegerRange(
    "STT_TIMEOUT_MS",
    source.STT_TIMEOUT_MS,
    300_000,
    1_000,
    1_800_000,
    issues,
  );
  const maxAudioBytes = parseIntegerRange(
    "STT_MAX_AUDIO_BYTES",
    source.STT_MAX_AUDIO_BYTES,
    104_857_600,
    1_024,
    1_073_741_824,
    issues,
  );
  return Object.freeze({
    ...(providerId ? { providerId } : {}),
    ...(endpoint ? { endpoint: endpoint.toString() } : {}),
    ...(apiKey ? { apiKey } : {}),
    maxConcurrency,
    timeoutMs,
    maxAudioBytes,
  });
}

export function loadConfig(
  source: ConfigurationEnvironment = process.env,
): AppConfig {
  const issues: ConfigIssue[] = [];
  const environment = parseEnvironment(source.NODE_ENV, issues);
  const host = parseHost(source.WORKFORCE_HOST, issues);
  const port = parsePort(source.WORKFORCE_PORT, issues);
  const level = parseLogLevel(source.LOG_LEVEL, environment, issues);
  const skillsRoot = parseSkillsRoot(source.SKILLS_ROOT, issues);
  const runtimeProfiles = parseRuntimeProfiles(
    source.CODEX_RUNTIME_PROFILES,
    issues,
  );
  const internalSecret = parseInternalSecret(
    source.WORKFORCE_INTERNAL_SECRET,
    environment,
    issues,
  );
  const tts = parseTTSConfig(source, environment, issues);
  const stt = parseSTTConfig(source, environment, issues);

  if (issues.length > 0 || !environment)
    throw new ConfigValidationError(issues);

  return Object.freeze({
    environment,
    server: Object.freeze({ host, port }),
    logging: Object.freeze({ level }),
    skills: Object.freeze({ root: skillsRoot }),
    runtime: Object.freeze({ profileIds: runtimeProfiles }),
    speech: Object.freeze({ tts, stt }),
    security: Object.freeze(internalSecret ? { internalSecret } : {}),
  });
}

export function validateProcessConfig(): AppConfig {
  return loadConfig(process.env);
}

export function getSafeConfigSummary(config: AppConfig): SafeConfigSummary {
  return Object.freeze({
    environment: config.environment,
    server: config.server,
    logging: config.logging,
    skills: config.skills,
    runtime: config.runtime,
    speech: Object.freeze({
      tts: Object.freeze({
        ...(config.speech.tts.providerId
          ? { providerId: config.speech.tts.providerId }
          : {}),
        endpointConfigured: config.speech.tts.endpoint !== undefined,
        apiKeyConfigured: config.speech.tts.apiKey !== undefined,
        maxConcurrency: config.speech.tts.maxConcurrency,
        timeoutMs: config.speech.tts.timeoutMs,
      }),
      stt: Object.freeze({
        ...(config.speech.stt.providerId
          ? { providerId: config.speech.stt.providerId }
          : {}),
        endpointConfigured: config.speech.stt.endpoint !== undefined,
        apiKeyConfigured: config.speech.stt.apiKey !== undefined,
        maxConcurrency: config.speech.stt.maxConcurrency,
        timeoutMs: config.speech.stt.timeoutMs,
        maxAudioBytes: config.speech.stt.maxAudioBytes,
      }),
    }),
    security: Object.freeze({
      internalSecretConfigured: config.security.internalSecret !== undefined,
    }),
  });
}
