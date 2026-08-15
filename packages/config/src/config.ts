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

export function loadConfig(
  source: ConfigurationEnvironment = process.env,
): AppConfig {
  const issues: ConfigIssue[] = [];
  const environment = parseEnvironment(source.NODE_ENV, issues);
  const host = parseHost(source.WORKFORCE_HOST, issues);
  const port = parsePort(source.WORKFORCE_PORT, issues);
  const level = parseLogLevel(source.LOG_LEVEL, environment, issues);
  const skillsRoot = parseSkillsRoot(source.SKILLS_ROOT, issues);
  const internalSecret = parseInternalSecret(
    source.WORKFORCE_INTERNAL_SECRET,
    environment,
    issues,
  );

  if (issues.length > 0 || !environment)
    throw new ConfigValidationError(issues);

  return Object.freeze({
    environment,
    server: Object.freeze({ host, port }),
    logging: Object.freeze({ level }),
    skills: Object.freeze({ root: skillsRoot }),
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
    security: Object.freeze({
      internalSecretConfigured: config.security.internalSecret !== undefined,
    }),
  });
}
