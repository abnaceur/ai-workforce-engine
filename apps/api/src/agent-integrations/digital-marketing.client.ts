export interface RemoteAgentUpdate {
  readonly id: string;
  readonly type: string;
  readonly status: string;
  readonly summary: string;
  readonly occurredAt: string;
  readonly reference?: string;
}

export interface RemoteAgentTaskDefinition {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly acceptsReference: boolean;
}

export interface RemoteTaskDispatch {
  readonly accepted: boolean;
  readonly duplicate?: boolean;
  readonly task: {
    readonly id: string;
    readonly label: string;
    readonly description?: string;
  };
  readonly workflowId: string;
  readonly reference?: string;
}

export interface DigitalMarketingAgentConfiguration {
  readonly enabled: boolean;
  readonly workerSlug: string;
  readonly origin?: string;
  readonly token?: string;
  readonly timeoutMs: number;
}

export class AgentIntegrationError extends Error {
  constructor(
    readonly code:
      | "AGENT_INTEGRATION_NOT_CONFIGURED"
      | "AGENT_INTEGRATION_UNAVAILABLE"
      | "AGENT_TASK_REJECTED",
    message: string,
  ) {
    super(message);
    this.name = "AgentIntegrationError";
  }
}

export function loadDigitalMarketingAgentConfiguration(
  source: Readonly<Record<string, string | undefined>> = process.env,
): DigitalMarketingAgentConfiguration {
  const originValue = source.DIGITAL_MARKETING_AGENT_URL?.trim();
  const token = source.DIGITAL_MARKETING_AGENT_TOKEN?.trim();
  const enabled = Boolean(originValue || token);
  let origin: string | undefined;
  if (enabled) {
    if (!originValue || !token || token.length < 32)
      throw new Error(
        "DIGITAL_MARKETING_AGENT_URL and a DIGITAL_MARKETING_AGENT_TOKEN of at least 32 characters are required together",
      );
    const url = new URL(originValue);
    const local = ["127.0.0.1", "localhost"].includes(url.hostname);
    if (
      url.protocol !== "https:" &&
      !(source.NODE_ENV !== "production" && local)
    )
      throw new Error(
        "DIGITAL_MARKETING_AGENT_URL must use HTTPS outside local development",
      );
    if (url.username || url.password || url.search || url.hash)
      throw new Error(
        "DIGITAL_MARKETING_AGENT_URL must not include credentials, query, or fragment",
      );
    origin = url.toString().replace(/\/$/u, "");
  }
  const timeoutMs = Number(
    source.DIGITAL_MARKETING_AGENT_TIMEOUT_MS ?? "10000",
  );
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 500 ||
    timeoutMs > 120_000
  )
    throw new Error(
      "DIGITAL_MARKETING_AGENT_TIMEOUT_MS must be between 500 and 120000",
    );
  return Object.freeze({
    enabled,
    workerSlug:
      source.DIGITAL_MARKETING_WORKER_SLUG?.trim() ||
      "1122-digital-marketing-agent",
    ...(origin ? { origin } : {}),
    ...(token ? { token } : {}),
    timeoutMs,
  });
}

export class DigitalMarketingAgentClient {
  constructor(
    private readonly configuration: DigitalMarketingAgentConfiguration,
  ) {}

  get enabled(): boolean {
    return this.configuration.enabled;
  }

  isWorker(slug: string): boolean {
    return slug === this.configuration.workerSlug;
  }

  async updates(limit = 25): Promise<readonly RemoteAgentUpdate[]> {
    const response = await this.request<{
      readonly items: readonly RemoteAgentUpdate[];
    }>(`/workforce/v1/updates?limit=${Math.max(1, Math.min(limit, 100))}`);
    return Object.freeze([...response.items]);
  }

  async tasks(): Promise<readonly RemoteAgentTaskDefinition[]> {
    const response = await this.request<{
      readonly tasks: readonly RemoteAgentTaskDefinition[];
    }>("/workforce/v1/tasks");
    return Object.freeze([...response.tasks]);
  }

  dispatch(input: {
    readonly taskId: string;
    readonly reference?: string;
    readonly idempotencyKey?: string;
  }): Promise<RemoteTaskDispatch> {
    return this.request("/workforce/v1/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (
      !this.configuration.enabled ||
      !this.configuration.origin ||
      !this.configuration.token
    )
      throw new AgentIntegrationError(
        "AGENT_INTEGRATION_NOT_CONFIGURED",
        "The digital-marketing agent integration is not configured",
      );
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.configuration.timeoutMs,
    );
    try {
      const response = await fetch(`${this.configuration.origin}${path}`, {
        ...init,
        headers: {
          ...init.headers,
          authorization: `Bearer ${this.configuration.token}`,
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        const rejected = response.status >= 400 && response.status < 500;
        throw new AgentIntegrationError(
          rejected ? "AGENT_TASK_REJECTED" : "AGENT_INTEGRATION_UNAVAILABLE",
          rejected
            ? "The digital-marketing agent rejected the request"
            : "The digital-marketing agent is unavailable",
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof AgentIntegrationError) throw error;
      throw new AgentIntegrationError(
        "AGENT_INTEGRATION_UNAVAILABLE",
        "The digital-marketing agent is unavailable",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
