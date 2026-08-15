import { Codex, type CodexOptions, type ThreadOptions } from "@openai/codex-sdk";
import type { CodexAdapterConfig } from "./config.js";
import type { CodexClientTransport, CodexThreadTransport } from "./contracts.js";

const ENVIRONMENT_ALLOWLIST = [
  "PATH",
  "HOME",
  "CODEX_HOME",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
] as const;

export interface CodexSdkClientOptions {
  readonly codexPathOverride?: string;
  readonly environment?: Readonly<Record<string, string>>;
}

export function codexChildEnvironment(
  source: NodeJS.ProcessEnv = process.env,
): Readonly<Record<string, string>> {
  const environment: Record<string, string> = {};
  for (const key of ENVIRONMENT_ALLOWLIST) {
    const value = source[key];
    if (value !== undefined) environment[key] = value;
  }
  return Object.freeze(environment);
}

export class CodexSdkClient implements CodexClientTransport {
  private readonly client: Codex;
  private readonly threadOptions: ThreadOptions;

  constructor(
    config: CodexAdapterConfig,
    options: CodexSdkClientOptions = {},
  ) {
    const clientOptions: CodexOptions = {
      env: options.environment
        ? { ...options.environment }
        : { ...codexChildEnvironment() },
      ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      ...(options.codexPathOverride
        ? { codexPathOverride: options.codexPathOverride }
        : {}),
    };
    this.client = new Codex(clientOptions);
    this.threadOptions = Object.freeze({
      model: config.model,
      sandboxMode: config.sandboxMode,
      workingDirectory: config.workingDirectory,
      skipGitRepoCheck: false,
      modelReasoningEffort: config.reasoningEffort,
      networkAccessEnabled: config.networkAccessEnabled,
      webSearchMode: config.webSearchMode,
      approvalPolicy: config.approvalPolicy,
    });
  }

  startThread(options: ThreadOptions = this.threadOptions): CodexThreadTransport {
    return this.client.startThread(options);
  }

  resumeThread(
    id: string,
    options: ThreadOptions = this.threadOptions,
  ): CodexThreadTransport {
    return this.client.resumeThread(id, options);
  }

  get defaultThreadOptions(): ThreadOptions {
    return this.threadOptions;
  }
}
