export type DatabaseEnvironment = Readonly<Record<string, string | undefined>>;

export interface DatabaseConfig {
  readonly url: string;
  readonly poolSize: number;
}

export interface DatabaseConfigIssue {
  readonly key: string;
  readonly message: string;
}

export class DatabaseConfigValidationError extends Error {
  readonly issues: readonly DatabaseConfigIssue[];

  constructor(issues: readonly DatabaseConfigIssue[]) {
    super(
      `Invalid database configuration: ${issues
        .map((issue) => `${issue.key} ${issue.message}`)
        .join(", ")}`,
    );
    this.name = "DatabaseConfigValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

function parseDatabaseUrl(
  value: string | undefined,
  issues: DatabaseConfigIssue[],
): string | undefined {
  if (!value) {
    issues.push({ key: "DATABASE_URL", message: "is required" });
    return undefined;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
      issues.push({
        key: "DATABASE_URL",
        message: "must use the postgres or postgresql protocol",
      });
      return undefined;
    }
    if (!url.hostname || !url.pathname || url.pathname === "/") {
      issues.push({
        key: "DATABASE_URL",
        message: "must include a host and database name",
      });
      return undefined;
    }
  } catch {
    issues.push({
      key: "DATABASE_URL",
      message: "must be a valid PostgreSQL connection URL",
    });
    return undefined;
  }

  return value;
}

function parsePoolSize(
  value: string | undefined,
  issues: DatabaseConfigIssue[],
): number {
  if (value === undefined) return 10;
  if (!/^\d+$/.test(value)) {
    issues.push({
      key: "DATABASE_POOL_SIZE",
      message: "must be an integer between 1 and 100",
    });
    return 10;
  }

  const poolSize = Number(value);
  if (!Number.isSafeInteger(poolSize) || poolSize < 1 || poolSize > 100) {
    issues.push({
      key: "DATABASE_POOL_SIZE",
      message: "must be an integer between 1 and 100",
    });
    return 10;
  }
  return poolSize;
}

export function loadDatabaseConfig(
  source: DatabaseEnvironment = process.env,
): DatabaseConfig {
  const issues: DatabaseConfigIssue[] = [];
  const url = parseDatabaseUrl(source.DATABASE_URL, issues);
  const poolSize = parsePoolSize(source.DATABASE_POOL_SIZE, issues);

  if (issues.length > 0 || !url)
    throw new DatabaseConfigValidationError(issues);

  return Object.freeze({ url, poolSize });
}
