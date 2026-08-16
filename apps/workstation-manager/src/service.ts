import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import type {
  CaptureWorkstationScreenRequest,
  CapturableWorkstationManager,
  CreateWorkstationRequest,
  DestroyWorkstationRequest,
  ManagedWorkstation,
  ManagedWorkstationStatus,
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
  WorkstationScreenTarget,
  WorkstationProfile,
  WorkstationResourceLimits,
  WriteWorkstationFileRequest,
} from "@1122/workstation-client";
import {
  WORKSTATION_DIRECTORY_CATALOG,
  WORKSTATION_STANDARD_DIRECTORIES,
  type WorkstationDirectory,
} from "@1122/workstation-client";
import type { DockerCommandRunner, ProcessRunResult } from "./runner.js";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ENVIRONMENT_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
const SENSITIVE_ENVIRONMENT_NAME =
  /(?:^|_)(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY|PRIVATE_KEY)(?:_|$)/;
const DEFAULT_LIMITS: WorkstationResourceLimits = Object.freeze({
  cpus: 1,
  memoryBytes: 1_073_741_824,
  pids: 256,
  workspaceBytes: 5_368_709_120,
});
const SCREEN_WIDTH = 1280;
const SCREEN_HEIGHT = 720;
const DEFAULT_CAPTURE_BYTES = 5_242_880;

interface ActiveScreenStream extends WorkstationScreenStream {
  readonly expiresAtMs: number;
}

export class WorkstationManagerError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = "WorkstationManagerError";
    this.code = code;
    this.retryable = retryable;
  }
}

interface DockerInspect {
  readonly Id: string;
  readonly Config: {
    readonly Labels: Readonly<Record<string, string>>;
  };
  readonly State: {
    readonly Status: string;
    readonly ExitCode: number;
    readonly Health?: { readonly Status: string };
  };
  readonly HostConfig: {
    readonly NanoCpus: number;
    readonly Memory: number;
    readonly PidsLimit: number | null;
  };
}

function parseWorkspaceDirectories(
  raw: string | undefined,
): readonly WorkstationDirectory[] {
  const directories = raw?.split(":") ?? [];
  if (
    WORKSTATION_STANDARD_DIRECTORIES.some(
      (directory) => !directories.includes(directory),
    ) ||
    new Set(directories).size !== directories.length ||
    directories.some(
      (directory) =>
        !WORKSTATION_DIRECTORY_CATALOG.includes(
          directory as WorkstationDirectory,
        ),
    )
  )
    throw new WorkstationManagerError(
      "WORKSTATION_METADATA_INVALID",
      "Workstation directory metadata is invalid",
    );
  return Object.freeze(directories as WorkstationDirectory[]);
}

function requireUuid(name: string, value: string): void {
  if (!UUID_V4.test(value))
    throw new WorkstationManagerError(
      "WORKSTATION_VALIDATION",
      `${name} must be a UUID v4`,
    );
}

function limits(
  input: CreateWorkstationRequest["resourceLimits"],
): WorkstationResourceLimits {
  const value = {
    cpus: input?.cpus ?? DEFAULT_LIMITS.cpus,
    memoryBytes: input?.memoryBytes ?? DEFAULT_LIMITS.memoryBytes,
    pids: input?.pids ?? DEFAULT_LIMITS.pids,
    workspaceBytes: input?.workspaceBytes ?? DEFAULT_LIMITS.workspaceBytes,
  };
  if (!Number.isFinite(value.cpus) || value.cpus < 0.1 || value.cpus > 64)
    throw new WorkstationManagerError(
      "WORKSTATION_VALIDATION",
      "CPU limit must be between 0.1 and 64",
    );
  if (
    !Number.isSafeInteger(value.memoryBytes) ||
    value.memoryBytes < 67_108_864 ||
    value.memoryBytes > 137_438_953_472
  )
    throw new WorkstationManagerError(
      "WORKSTATION_VALIDATION",
      "Memory limit must be between 64 MiB and 128 GiB",
    );
  if (!Number.isSafeInteger(value.pids) || value.pids < 16 || value.pids > 4096)
    throw new WorkstationManagerError(
      "WORKSTATION_VALIDATION",
      "PID limit must be between 16 and 4096",
    );
  if (
    !Number.isSafeInteger(value.workspaceBytes) ||
    value.workspaceBytes < 1_048_576 ||
    value.workspaceBytes > 1_099_511_627_776
  )
    throw new WorkstationManagerError(
      "WORKSTATION_VALIDATION",
      "Workspace limit must be between 1 MiB and 1 TiB",
    );
  return Object.freeze(value);
}

function workspacePath(raw: string): string {
  if (!raw.startsWith("/") || raw.includes("\0"))
    throw new WorkstationManagerError(
      "WORKSTATION_PATH_INVALID",
      "Workstation path must be absolute",
    );
  const normalized = posix.normalize(raw);
  if (normalized !== "/workspace" && !normalized.startsWith("/workspace/"))
    throw new WorkstationManagerError(
      "WORKSTATION_PATH_INVALID",
      "Workstation path must remain inside /workspace",
    );
  return normalized;
}

function statusOf(inspect: DockerInspect): ManagedWorkstationStatus {
  switch (inspect.State.Status) {
    case "created":
      return "created";
    case "restarting":
      return "starting";
    case "running":
      return "running";
    case "paused":
      return "paused";
    case "exited":
      return inspect.State.ExitCode === 0 || inspect.State.ExitCode === 143
        ? "stopped"
        : "error";
    default:
      return "error";
  }
}

function healthOf(inspect: DockerInspect): WorkstationHealthStatus {
  const status = inspect.State.Health?.Status;
  if (status === "healthy" || status === "unhealthy" || status === "starting")
    return status;
  return "none";
}

function expectSuccess(
  result: ProcessRunResult,
  code: string,
  retryable = true,
): Buffer {
  if (result.timedOut)
    throw new WorkstationManagerError(
      "WORKSTATION_DOCKER_TIMEOUT",
      "Docker operation timed out",
      true,
    );
  if (result.outputLimitExceeded)
    throw new WorkstationManagerError(
      "WORKSTATION_OUTPUT_LIMIT",
      "Docker operation exceeded its output limit",
    );
  if (result.exitCode !== 0)
    throw new WorkstationManagerError(
      code,
      "Docker operation failed",
      retryable,
    );
  return result.stdout;
}

export interface DockerWorkstationManagerOptions {
  readonly runner: DockerCommandRunner;
  readonly profiles: readonly WorkstationProfile[];
  readonly healthTimeoutMs?: number;
}

export class DockerWorkstationManager implements CapturableWorkstationManager {
  private readonly runner: DockerCommandRunner;
  private readonly profiles = new Map<string, WorkstationProfile>();
  private readonly healthTimeoutMs: number;
  private readonly screenStreams = new Map<string, ActiveScreenStream>();

  constructor(options: DockerWorkstationManagerOptions) {
    this.runner = options.runner;
    this.healthTimeoutMs = options.healthTimeoutMs ?? 60_000;
    for (const profile of options.profiles) {
      if (this.profiles.has(profile.id))
        throw new WorkstationManagerError(
          "WORKSTATION_PROFILE_DUPLICATE",
          "Workstation profile is duplicated",
        );
      this.profiles.set(profile.id, profile);
    }
  }

  async create(request: CreateWorkstationRequest): Promise<ManagedWorkstation> {
    requireUuid("workstationId", request.workstationId);
    requireUuid("workerId", request.workerId);
    const profile = this.profiles.get(request.profileId);
    if (!profile)
      throw new WorkstationManagerError(
        "WORKSTATION_PROFILE_NOT_FOUND",
        "Workstation profile is not configured",
      );
    if (await this.findContainer(request.workstationId))
      throw new WorkstationManagerError(
        "WORKSTATION_ALREADY_EXISTS",
        "Workstation already exists",
      );
    const resourceLimits = limits(request.resourceLimits);
    const volume = `workstation-${request.workstationId}-workspace`;
    const name = `worker-${request.workerId}-${request.workstationId}`;
    expectSuccess(
      await this.runner.run([
        "volume",
        "create",
        "--label",
        "ai.1122.managed=true",
        "--label",
        `ai.1122.workstation.id=${request.workstationId}`,
        volume,
      ]),
      "WORKSTATION_VOLUME_CREATE_FAILED",
    );
    const created = await this.runner.run([
      "create",
      "--name",
      name,
      "--label",
      "ai.1122.managed=true",
      "--label",
      `ai.1122.workstation.id=${request.workstationId}`,
      "--label",
      `ai.1122.worker.id=${request.workerId}`,
      "--label",
      `ai.1122.profile.id=${profile.id}`,
      "--label",
      `ai.1122.workspace.volume=${volume}`,
      "--label",
      `ai.1122.workspace.quota=${resourceLimits.workspaceBytes}`,
      "--label",
      `ai.1122.workspace.directories=${profile.workspaceDirectories.join(":")}`,
      "--cpus",
      String(resourceLimits.cpus),
      "--memory",
      String(resourceLimits.memoryBytes),
      "--pids-limit",
      String(resourceLimits.pids),
      "--ulimit",
      `fsize=${resourceLimits.workspaceBytes}:${resourceLimits.workspaceBytes}`,
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges:true",
      "--network",
      "none",
      "--ipc",
      "private",
      "--shm-size",
      "67108864",
      "--user",
      "1122:1122",
      "--workdir",
      "/workspace",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,nodev,size=67108864,uid=1122,gid=1122,mode=0700",
      "--tmpfs",
      "/home/worker:rw,nosuid,nodev,size=67108864,uid=1122,gid=1122,mode=0700",
      "--env",
      `WORKSPACE_QUOTA_BYTES=${resourceLimits.workspaceBytes}`,
      "--env",
      `WORKSPACE_DIRECTORIES=${profile.workspaceDirectories.join(":")}`,
      "--mount",
      `type=volume,source=${volume},target=${profile.persistentVolumeTarget}`,
      profile.image,
    ]);
    if (created.exitCode !== 0) {
      await this.runner.run(["volume", "rm", "--force", volume]);
      expectSuccess(created, "WORKSTATION_CREATE_FAILED");
    }
    return this.status(request.workstationId);
  }

  async start(workstationId: string): Promise<ManagedWorkstation> {
    const container = await this.requireContainer(workstationId);
    expectSuccess(
      await this.runner.run(["start", container]),
      "WORKSTATION_START_FAILED",
    );
    await this.waitForHealth(workstationId);
    return this.status(workstationId);
  }

  async stop(workstationId: string): Promise<ManagedWorkstation> {
    const container = await this.requireContainer(workstationId);
    expectSuccess(
      await this.runner.run(["stop", "--time", "10", container], {
        timeoutMs: 20_000,
      }),
      "WORKSTATION_STOP_FAILED",
    );
    return this.status(workstationId);
  }

  async restart(workstationId: string): Promise<ManagedWorkstation> {
    const container = await this.requireContainer(workstationId);
    expectSuccess(
      await this.runner.run(["restart", "--time", "10", container], {
        timeoutMs: 20_000,
      }),
      "WORKSTATION_RESTART_FAILED",
    );
    await this.waitForHealth(workstationId);
    return this.status(workstationId);
  }

  async destroy(request: DestroyWorkstationRequest): Promise<void> {
    const inspect = await this.inspect(request.workstationId);
    expectSuccess(
      await this.runner.run(["rm", "--force", inspect.Id]),
      "WORKSTATION_DESTROY_FAILED",
    );
    if (!request.retainWorkspace) {
      const volume = inspect.Config.Labels["ai.1122.workspace.volume"];
      if (!volume)
        throw new WorkstationManagerError(
          "WORKSTATION_METADATA_INVALID",
          "Workstation volume metadata is missing",
        );
      expectSuccess(
        await this.runner.run(["volume", "rm", "--force", volume]),
        "WORKSTATION_VOLUME_DESTROY_FAILED",
      );
    }
  }

  async status(workstationId: string): Promise<ManagedWorkstation> {
    const inspect = await this.inspect(workstationId);
    const labels = inspect.Config.Labels;
    const workerId = labels["ai.1122.worker.id"];
    const profileId = labels["ai.1122.profile.id"];
    const workspaceVolume = labels["ai.1122.workspace.volume"];
    const workspaceQuota = Number(labels["ai.1122.workspace.quota"]);
    const workspaceDirectories = parseWorkspaceDirectories(
      labels["ai.1122.workspace.directories"],
    );
    if (
      !workerId ||
      !profileId ||
      !workspaceVolume ||
      !Number.isSafeInteger(workspaceQuota) ||
      workspaceQuota < 1
    )
      throw new WorkstationManagerError(
        "WORKSTATION_METADATA_INVALID",
        "Workstation metadata is incomplete",
      );
    return Object.freeze({
      id: workstationId,
      workerId,
      profileId,
      containerId: inspect.Id,
      workspaceVolume,
      workspaceDirectories,
      status: statusOf(inspect),
      health: healthOf(inspect),
      resourceLimits: Object.freeze({
        cpus: inspect.HostConfig.NanoCpus / 1_000_000_000,
        memoryBytes: inspect.HostConfig.Memory,
        pids: inspect.HostConfig.PidsLimit ?? 0,
        workspaceBytes: workspaceQuota,
      }),
    });
  }

  async health(workstationId: string): Promise<WorkstationHealthStatus> {
    return (await this.status(workstationId)).health;
  }

  async exec(request: WorkstationExecRequest): Promise<WorkstationExecResult> {
    const workstation = await this.status(request.workstationId);
    if (workstation.status !== "running")
      throw new WorkstationManagerError(
        "WORKSTATION_NOT_RUNNING",
        "Workstation must be running before execution",
      );
    await this.assertWorkspaceWithinQuota(workstation);
    if (
      request.command.length === 0 ||
      request.command.length > 100 ||
      request.command.some((argument) => !argument || argument.includes("\0"))
    )
      throw new WorkstationManagerError(
        "WORKSTATION_COMMAND_INVALID",
        "Workstation command is invalid",
      );
    const cwd = workspacePath(request.cwd ?? "/workspace");
    const timeoutMs = request.timeoutMs ?? 30_000;
    if (
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 100 ||
      timeoutMs > 300_000
    )
      throw new WorkstationManagerError(
        "WORKSTATION_EXEC_LIMIT_INVALID",
        "Execution timeout is invalid",
      );
    const maxOutputBytes = request.maxOutputBytes ?? 1_048_576;
    if (
      !Number.isSafeInteger(maxOutputBytes) ||
      maxOutputBytes < 1 ||
      maxOutputBytes > 10_485_760
    )
      throw new WorkstationManagerError(
        "WORKSTATION_EXEC_LIMIT_INVALID",
        "Execution output limit is invalid",
      );
    const environment = Object.entries(request.environment ?? {});
    if (
      environment.length > 32 ||
      environment.some(
        ([name, value]) =>
          !ENVIRONMENT_NAME.test(name) ||
          typeof value !== "string" ||
          value.length > 4096 ||
          value.includes("\0"),
      )
    )
      throw new WorkstationManagerError(
        "WORKSTATION_ENVIRONMENT_INVALID",
        "Execution environment is invalid",
      );
    if (environment.some(([name]) => SENSITIVE_ENVIRONMENT_NAME.test(name)))
      throw new WorkstationManagerError(
        "WORKSTATION_ENVIRONMENT_INVALID",
        "Secret-bearing execution environment variables are forbidden",
      );
    const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
    const args = [
      "exec",
      "--user",
      "worker:worker",
      "--workdir",
      cwd,
      ...environment.flatMap(([name, value]) => ["--env", `${name}=${value}`]),
      workstation.containerId,
      "timeout",
      "--signal=KILL",
      `${seconds}s`,
      ...request.command,
    ];
    const result = await this.runner.run(args, {
      timeoutMs: timeoutMs + 5_000,
      maxOutputBytes,
    });
    if (result.outputLimitExceeded)
      throw new WorkstationManagerError(
        "WORKSTATION_OUTPUT_LIMIT",
        "Workstation execution exceeded its output limit",
      );
    return Object.freeze({
      exitCode: result.exitCode,
      stdout: result.stdout.toString("utf8"),
      stderr: result.stderr.toString("utf8"),
      durationMs: result.durationMs,
      timedOut:
        result.timedOut || result.exitCode === 124 || result.exitCode === 137,
    });
  }

  async writeFile(request: WriteWorkstationFileRequest): Promise<void> {
    const workstation = await this.status(request.workstationId);
    if (workstation.status !== "running")
      throw new WorkstationManagerError(
        "WORKSTATION_NOT_RUNNING",
        "Workstation must be running before file transfer",
      );
    const path = workspacePath(request.path);
    const content = Buffer.from(request.contentBase64, "base64");
    if (content.length > 10_485_760)
      throw new WorkstationManagerError(
        "WORKSTATION_FILE_TOO_LARGE",
        "Workstation file exceeds 10 MiB",
      );
    const usage = await this.workspaceUsage(workstation);
    if (usage + content.length > workstation.resourceLimits.workspaceBytes)
      throw new WorkstationManagerError(
        "WORKSTATION_DISK_QUOTA",
        "Workstation workspace quota would be exceeded",
      );
    const result = await this.runner.run(
      [
        "exec",
        "--interactive",
        "--user",
        "worker:worker",
        workstation.containerId,
        "sh",
        "-c",
        'set -eu; parent=$(readlink -f "$(dirname "$1")"); case "$parent" in /workspace|/workspace/*) ;; *) exit 73 ;; esac; test ! -L "$1"; umask 077; cat > "$1"',
        "sh",
        path,
      ],
      { input: content, timeoutMs: 30_000, maxOutputBytes: 65_536 },
    );
    expectSuccess(result, "WORKSTATION_FILE_WRITE_FAILED");
  }

  async readFile(
    request: ReadWorkstationFileRequest,
  ): Promise<WorkstationFileResult> {
    const workstation = await this.status(request.workstationId);
    const path = workspacePath(request.path);
    const maxBytes = request.maxBytes ?? 10_485_760;
    if (
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 10_485_760
    )
      throw new WorkstationManagerError(
        "WORKSTATION_FILE_LIMIT_INVALID",
        "Workstation file read limit is invalid",
      );
    const result = await this.runner.run(
      [
        "exec",
        "--user",
        "worker:worker",
        workstation.containerId,
        "sh",
        "-c",
        'set -eu; target=$(readlink -f "$1"); case "$target" in /workspace|/workspace/*) ;; *) exit 73 ;; esac; exec cat -- "$target"',
        "sh",
        path,
      ],
      { timeoutMs: 30_000, maxOutputBytes: maxBytes },
    );
    const content = expectSuccess(
      result,
      "WORKSTATION_FILE_READ_FAILED",
      false,
    );
    return Object.freeze({
      path,
      contentBase64: content.toString("base64"),
      size: content.length,
    });
  }

  async readLogs(request: ReadWorkstationLogsRequest): Promise<string> {
    const container = await this.requireContainer(request.workstationId);
    const tail = request.tail ?? 200;
    const maxBytes = request.maxBytes ?? 1_048_576;
    if (!Number.isSafeInteger(tail) || tail < 1 || tail > 10_000)
      throw new WorkstationManagerError(
        "WORKSTATION_LOG_LIMIT_INVALID",
        "Workstation log tail is invalid",
      );
    if (
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 10_485_760
    )
      throw new WorkstationManagerError(
        "WORKSTATION_LOG_LIMIT_INVALID",
        "Workstation log byte limit is invalid",
      );
    const result = await this.runner.run(
      ["logs", "--timestamps", "--tail", String(tail), container],
      { timeoutMs: 30_000, maxOutputBytes: maxBytes },
    );
    expectSuccess(result, "WORKSTATION_LOG_READ_FAILED");
    return Buffer.concat([result.stdout, result.stderr]).toString("utf8");
  }

  async captureScreen(
    request: CaptureWorkstationScreenRequest,
  ): Promise<WorkstationScreenCapture> {
    const workstation = await this.status(request.workstationId);
    if (workstation.status !== "running")
      throw new WorkstationManagerError(
        "WORKSTATION_NOT_RUNNING",
        "Workstation must be running before screen capture",
      );
    const target = this.screenTarget(request.target);
    await this.assertScreenTargetAvailable(workstation, target);
    const maxBytes = request.maxBytes ?? DEFAULT_CAPTURE_BYTES;
    if (
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1_024 ||
      maxBytes > 10_485_760
    )
      throw new WorkstationManagerError(
        "WORKSTATION_CAPTURE_LIMIT_INVALID",
        "Screen capture byte limit is invalid",
      );
    const result = await this.runner.run(
      [
        "exec",
        "--user",
        "worker:worker",
        workstation.containerId,
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "x11grab",
        "-draw_mouse",
        "0",
        "-framerate",
        "1",
        "-video_size",
        `${SCREEN_WIDTH}x${SCREEN_HEIGHT}`,
        "-i",
        ":1122",
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "pipe:1",
      ],
      { timeoutMs: 15_000, maxOutputBytes: maxBytes },
    );
    const image = expectSuccess(result, "WORKSTATION_CAPTURE_FAILED", false);
    if (
      image.length < 8 ||
      !image
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      throw new WorkstationManagerError(
        "WORKSTATION_CAPTURE_INVALID",
        "Screen capture did not produce a PNG image",
      );
    return Object.freeze({
      workstationId: workstation.id,
      target,
      mediaType: "image/png",
      width: SCREEN_WIDTH,
      height: SCREEN_HEIGHT,
      contentBase64: image.toString("base64"),
      size: image.length,
      capturedAt: new Date().toISOString(),
    });
  }

  async startScreenStream(
    request: StartWorkstationScreenStreamRequest,
  ): Promise<WorkstationScreenStream> {
    const workstation = await this.status(request.workstationId);
    if (workstation.status !== "running")
      throw new WorkstationManagerError(
        "WORKSTATION_NOT_RUNNING",
        "Workstation must be running before screen streaming",
      );
    const target = this.screenTarget(request.target);
    await this.assertScreenTargetAvailable(workstation, target);
    const framesPerSecond = request.framesPerSecond ?? 5;
    const durationSeconds = request.durationSeconds ?? 60;
    if (
      !Number.isSafeInteger(framesPerSecond) ||
      framesPerSecond < 1 ||
      framesPerSecond > 30 ||
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds < 1 ||
      durationSeconds > 300
    )
      throw new WorkstationManagerError(
        "WORKSTATION_STREAM_LIMIT_INVALID",
        "Screen stream limits are invalid",
      );
    this.removeExpiredScreenStreams();
    const id = randomUUID();
    const now = Date.now();
    const stream: WorkstationScreenStream = Object.freeze({
      id,
      workstationId: workstation.id,
      target,
      framesPerSecond,
      width: SCREEN_WIDTH,
      height: SCREEN_HEIGHT,
      framePath: `/workstations/${workstation.id}/screen/streams/${id}/frame`,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + durationSeconds * 1_000).toISOString(),
    });
    this.screenStreams.set(
      id,
      Object.freeze({ ...stream, expiresAtMs: now + durationSeconds * 1_000 }),
    );
    return stream;
  }

  async readScreenStreamFrame(
    request: ReadWorkstationScreenStreamFrameRequest,
  ): Promise<WorkstationScreenCapture> {
    const stream = this.requireScreenStream(
      request.workstationId,
      request.streamId,
    );
    return this.captureScreen({
      workstationId: stream.workstationId,
      target: stream.target,
      ...(request.maxBytes === undefined ? {} : { maxBytes: request.maxBytes }),
    });
  }

  async stopScreenStream(
    request: StopWorkstationScreenStreamRequest,
  ): Promise<void> {
    this.requireScreenStream(request.workstationId, request.streamId);
    this.screenStreams.delete(request.streamId);
  }

  private screenTarget(value: string): WorkstationScreenTarget {
    if (value !== "desktop" && value !== "browser")
      throw new WorkstationManagerError(
        "WORKSTATION_CAPTURE_TARGET_INVALID",
        "Screen capture target is invalid",
      );
    return value;
  }

  private async assertScreenTargetAvailable(
    workstation: ManagedWorkstation,
    target: WorkstationScreenTarget,
  ): Promise<void> {
    if (target !== "browser") return;
    const result = await this.runner.run(
      [
        "exec",
        "--user",
        "worker:worker",
        workstation.containerId,
        "pgrep",
        "-x",
        "chromium",
      ],
      { timeoutMs: 5_000, maxOutputBytes: 65_536 },
    );
    if (result.exitCode !== 0)
      throw new WorkstationManagerError(
        "WORKSTATION_BROWSER_NOT_RUNNING",
        "Browser capture requires an active Chromium process",
      );
  }

  private removeExpiredScreenStreams(): void {
    const now = Date.now();
    for (const [id, stream] of this.screenStreams)
      if (stream.expiresAtMs <= now) this.screenStreams.delete(id);
  }

  private requireScreenStream(
    workstationId: string,
    streamId: string,
  ): ActiveScreenStream {
    requireUuid("workstationId", workstationId);
    requireUuid("streamId", streamId);
    this.removeExpiredScreenStreams();
    const stream = this.screenStreams.get(streamId);
    if (!stream || stream.workstationId !== workstationId)
      throw new WorkstationManagerError(
        "WORKSTATION_STREAM_NOT_FOUND",
        "Screen stream does not exist or has expired",
      );
    return stream;
  }

  private async findContainer(
    workstationId: string,
  ): Promise<string | undefined> {
    requireUuid("workstationId", workstationId);
    const result = await this.runner.run([
      "ps",
      "--all",
      "--quiet",
      "--filter",
      "label=ai.1122.managed=true",
      "--filter",
      `label=ai.1122.workstation.id=${workstationId}`,
    ]);
    const output = expectSuccess(result, "WORKSTATION_DISCOVERY_FAILED")
      .toString("utf8")
      .trim();
    if (!output) return undefined;
    const ids = output.split(/\s+/);
    if (ids.length !== 1)
      throw new WorkstationManagerError(
        "WORKSTATION_ID_COLLISION",
        "Multiple containers claim the workstation identity",
      );
    return ids[0];
  }

  private async requireContainer(workstationId: string): Promise<string> {
    const container = await this.findContainer(workstationId);
    if (!container)
      throw new WorkstationManagerError(
        "WORKSTATION_NOT_FOUND",
        "Workstation does not exist",
      );
    return container;
  }

  private async inspect(workstationId: string): Promise<DockerInspect> {
    const container = await this.requireContainer(workstationId);
    const result = await this.runner.run(["inspect", container], {
      maxOutputBytes: 2_097_152,
    });
    const raw = expectSuccess(result, "WORKSTATION_INSPECT_FAILED").toString(
      "utf8",
    );
    try {
      const values = JSON.parse(raw) as DockerInspect[];
      const inspect = values[0];
      if (!inspect) throw new Error("empty inspect response");
      return inspect;
    } catch {
      throw new WorkstationManagerError(
        "WORKSTATION_INSPECT_INVALID",
        "Docker returned invalid workstation metadata",
      );
    }
  }

  private async waitForHealth(workstationId: string): Promise<void> {
    const deadline = Date.now() + this.healthTimeoutMs;
    while (Date.now() < deadline) {
      const workstation = await this.status(workstationId);
      if (workstation.health === "healthy") return;
      if (workstation.health === "unhealthy" || workstation.status === "error")
        throw new WorkstationManagerError(
          "WORKSTATION_UNHEALTHY",
          "Workstation failed its health check",
          true,
        );
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new WorkstationManagerError(
      "WORKSTATION_HEALTH_TIMEOUT",
      "Workstation did not become healthy in time",
      true,
    );
  }

  private async workspaceUsage(
    workstation: ManagedWorkstation,
  ): Promise<number> {
    const result = await this.runner.run(
      [
        "exec",
        "--user",
        "worker:worker",
        workstation.containerId,
        "du",
        "-sb",
        "/workspace",
      ],
      { timeoutMs: 30_000, maxOutputBytes: 65_536 },
    );
    const output = expectSuccess(
      result,
      "WORKSTATION_QUOTA_CHECK_FAILED",
    ).toString("utf8");
    const size = Number(output.trim().split(/\s+/)[0]);
    if (!Number.isSafeInteger(size) || size < 0)
      throw new WorkstationManagerError(
        "WORKSTATION_QUOTA_CHECK_FAILED",
        "Workstation quota usage is invalid",
      );
    return size;
  }

  private async assertWorkspaceWithinQuota(
    workstation: ManagedWorkstation,
  ): Promise<void> {
    if (
      (await this.workspaceUsage(workstation)) >
      workstation.resourceLimits.workspaceBytes
    )
      throw new WorkstationManagerError(
        "WORKSTATION_DISK_QUOTA",
        "Workstation workspace quota is exceeded",
      );
  }
}
