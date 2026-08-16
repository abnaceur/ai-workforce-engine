import type {
  CreateWorkstationRequest,
  CaptureWorkstationScreenRequest,
  CapturableWorkstationManager,
  DestroyWorkstationRequest,
  ManagedWorkstation,
  ReadWorkstationFileRequest,
  ReadWorkstationLogsRequest,
  ReadWorkstationScreenStreamFrameRequest,
  StartWorkstationScreenStreamRequest,
  StopWorkstationScreenStreamRequest,
  WorkstationExecRequest,
  WorkstationExecResult,
  WorkstationFileResult,
  WorkstationHealthStatus,
  WorkstationScreenCapture,
  WorkstationScreenStream,
  WriteWorkstationFileRequest,
} from "./contracts.js";

export class WorkstationManagerClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Workstation manager request failed with ${code}`);
    this.name = "WorkstationManagerClientError";
    this.status = status;
    this.code = code;
  }
}

export interface HttpWorkstationManagerClientOptions {
  readonly baseUrl: string;
  readonly token: string;
  readonly fetch?: typeof fetch;
}

function validatedBaseUrl(raw: string): string {
  const url = new URL(raw);
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new Error("Workstation manager URL must use HTTPS or loopback HTTP");
  if (url.username || url.password || url.search || url.hash)
    throw new Error(
      "Workstation manager URL must not contain credentials or query data",
    );
  return url.toString().replace(/\/$/, "");
}

export class HttpWorkstationManagerClient implements CapturableWorkstationManager {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly requestFetch: typeof fetch;

  constructor(options: HttpWorkstationManagerClientOptions) {
    if (options.token.length < 32)
      throw new Error(
        "Workstation manager token must contain at least 32 characters",
      );
    this.baseUrl = validatedBaseUrl(options.baseUrl);
    this.token = options.token;
    this.requestFetch = options.fetch ?? fetch;
  }

  create(request: CreateWorkstationRequest): Promise<ManagedWorkstation> {
    return this.request("/workstations", "POST", request);
  }

  start(workstationId: string): Promise<ManagedWorkstation> {
    return this.request(`/workstations/${workstationId}/start`, "POST");
  }

  stop(workstationId: string): Promise<ManagedWorkstation> {
    return this.request(`/workstations/${workstationId}/stop`, "POST");
  }

  restart(workstationId: string): Promise<ManagedWorkstation> {
    return this.request(`/workstations/${workstationId}/restart`, "POST");
  }

  async destroy(request: DestroyWorkstationRequest): Promise<void> {
    const query = request.retainWorkspace ? "?retainWorkspace=true" : "";
    await this.request(
      `/workstations/${request.workstationId}${query}`,
      "DELETE",
    );
  }

  status(workstationId: string): Promise<ManagedWorkstation> {
    return this.request(`/workstations/${workstationId}`, "GET");
  }

  async health(workstationId: string): Promise<WorkstationHealthStatus> {
    const result = await this.request<{ status: WorkstationHealthStatus }>(
      `/workstations/${workstationId}/health`,
      "GET",
    );
    return result.status;
  }

  exec(request: WorkstationExecRequest): Promise<WorkstationExecResult> {
    const { workstationId, ...body } = request;
    return this.request(`/workstations/${workstationId}/exec`, "POST", body);
  }

  async writeFile(request: WriteWorkstationFileRequest): Promise<void> {
    const { workstationId, ...body } = request;
    await this.request(`/workstations/${workstationId}/files`, "POST", body);
  }

  readFile(
    request: ReadWorkstationFileRequest,
  ): Promise<WorkstationFileResult> {
    const query = new URLSearchParams({ path: request.path });
    if (request.maxBytes !== undefined)
      query.set("maxBytes", String(request.maxBytes));
    return this.request(
      `/workstations/${request.workstationId}/files?${query.toString()}`,
      "GET",
    );
  }

  readLogs(request: ReadWorkstationLogsRequest): Promise<string> {
    const query = new URLSearchParams();
    if (request.tail !== undefined) query.set("tail", String(request.tail));
    if (request.maxBytes !== undefined)
      query.set("maxBytes", String(request.maxBytes));
    return this.request<{ logs: string }>(
      `/workstations/${request.workstationId}/logs?${query.toString()}`,
      "GET",
    ).then(({ logs }) => logs);
  }

  captureScreen(
    request: CaptureWorkstationScreenRequest,
  ): Promise<WorkstationScreenCapture> {
    const { workstationId, ...body } = request;
    return this.request(
      `/workstations/${workstationId}/screen/captures`,
      "POST",
      body,
    );
  }

  startScreenStream(
    request: StartWorkstationScreenStreamRequest,
  ): Promise<WorkstationScreenStream> {
    const { workstationId, ...body } = request;
    return this.request(
      `/workstations/${workstationId}/screen/streams`,
      "POST",
      body,
    );
  }

  readScreenStreamFrame(
    request: ReadWorkstationScreenStreamFrameRequest,
  ): Promise<WorkstationScreenCapture> {
    const query = new URLSearchParams();
    if (request.maxBytes !== undefined)
      query.set("maxBytes", String(request.maxBytes));
    const suffix = query.size === 0 ? "" : `?${query.toString()}`;
    return this.request(
      `/workstations/${request.workstationId}/screen/streams/${request.streamId}/frame${suffix}`,
      "GET",
    );
  }

  async stopScreenStream(
    request: StopWorkstationScreenStreamRequest,
  ): Promise<void> {
    await this.request(
      `/workstations/${request.workstationId}/screen/streams/${request.streamId}`,
      "DELETE",
    );
  }

  private async request<Result>(
    path: string,
    method: string,
    body?: unknown,
  ): Promise<Result> {
    const response = await this.requestFetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        "x-workstation-manager-token": this.token,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      let code = "WORKSTATION_MANAGER_ERROR";
      try {
        const payload = (await response.json()) as { code?: unknown };
        if (typeof payload.code === "string") code = payload.code;
      } catch {
        // Error bodies are optional and never echoed into the client error.
      }
      throw new WorkstationManagerClientError(response.status, code);
    }
    if (response.status === 204) return undefined as Result;
    return (await response.json()) as Result;
  }
}
