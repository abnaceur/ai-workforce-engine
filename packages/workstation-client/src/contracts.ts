export type ManagedWorkstationStatus =
  | "created"
  | "starting"
  | "running"
  | "paused"
  | "stopped"
  | "error";

export type WorkstationHealthStatus =
  | "starting"
  | "healthy"
  | "unhealthy"
  | "none";

export interface WorkstationResourceLimits {
  readonly cpus: number;
  readonly memoryBytes: number;
  readonly pids: number;
  readonly workspaceBytes: number;
}

export interface ManagedWorkstation {
  readonly id: string;
  readonly workerId: string;
  readonly profileId: string;
  readonly containerId: string;
  readonly workspaceVolume: string;
  readonly workspaceDirectories: readonly WorkstationDirectory[];
  readonly status: ManagedWorkstationStatus;
  readonly health: WorkstationHealthStatus;
  readonly resourceLimits: WorkstationResourceLimits;
}

export interface CreateWorkstationRequest {
  readonly workstationId: string;
  readonly workerId: string;
  readonly profileId: string;
  readonly resourceLimits?: Partial<WorkstationResourceLimits>;
}

export interface DestroyWorkstationRequest {
  readonly workstationId: string;
  readonly retainWorkspace?: boolean;
}

export interface WorkstationExecRequest {
  readonly workstationId: string;
  readonly command: readonly string[];
  readonly cwd?: string;
  readonly environment?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export interface WorkstationExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly timedOut: boolean;
}

export interface WriteWorkstationFileRequest {
  readonly workstationId: string;
  readonly path: string;
  readonly contentBase64: string;
}

export interface ReadWorkstationFileRequest {
  readonly workstationId: string;
  readonly path: string;
  readonly maxBytes?: number;
}

export interface WorkstationFileResult {
  readonly path: string;
  readonly contentBase64: string;
  readonly size: number;
}

export interface ReadWorkstationLogsRequest {
  readonly workstationId: string;
  readonly tail?: number;
  readonly maxBytes?: number;
}

export type WorkstationScreenTarget = "desktop" | "browser";

export interface CaptureWorkstationScreenRequest {
  readonly workstationId: string;
  readonly target: WorkstationScreenTarget;
  readonly maxBytes?: number;
}

export interface WorkstationScreenCapture {
  readonly workstationId: string;
  readonly target: WorkstationScreenTarget;
  readonly mediaType: "image/png";
  readonly width: number;
  readonly height: number;
  readonly contentBase64: string;
  readonly size: number;
  readonly capturedAt: string;
}

export interface StartWorkstationScreenStreamRequest {
  readonly workstationId: string;
  readonly target: WorkstationScreenTarget;
  readonly framesPerSecond?: number;
  readonly durationSeconds?: number;
}

export interface WorkstationScreenStream {
  readonly id: string;
  readonly workstationId: string;
  readonly target: WorkstationScreenTarget;
  readonly framesPerSecond: number;
  readonly width: number;
  readonly height: number;
  readonly framePath: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface ReadWorkstationScreenStreamFrameRequest {
  readonly workstationId: string;
  readonly streamId: string;
  readonly maxBytes?: number;
}

export interface StopWorkstationScreenStreamRequest {
  readonly workstationId: string;
  readonly streamId: string;
}

export interface WorkstationManager {
  create(request: CreateWorkstationRequest): Promise<ManagedWorkstation>;
  start(workstationId: string): Promise<ManagedWorkstation>;
  stop(workstationId: string): Promise<ManagedWorkstation>;
  restart(workstationId: string): Promise<ManagedWorkstation>;
  destroy(request: DestroyWorkstationRequest): Promise<void>;
  status(workstationId: string): Promise<ManagedWorkstation>;
  health(workstationId: string): Promise<WorkstationHealthStatus>;
  exec(request: WorkstationExecRequest): Promise<WorkstationExecResult>;
  writeFile(request: WriteWorkstationFileRequest): Promise<void>;
  readFile(request: ReadWorkstationFileRequest): Promise<WorkstationFileResult>;
  readLogs(request: ReadWorkstationLogsRequest): Promise<string>;
}

export interface WorkstationScreenCaptureManager {
  captureScreen(
    request: CaptureWorkstationScreenRequest,
  ): Promise<WorkstationScreenCapture>;
  startScreenStream(
    request: StartWorkstationScreenStreamRequest,
  ): Promise<WorkstationScreenStream>;
  readScreenStreamFrame(
    request: ReadWorkstationScreenStreamFrameRequest,
  ): Promise<WorkstationScreenCapture>;
  stopScreenStream(request: StopWorkstationScreenStreamRequest): Promise<void>;
}

export type CapturableWorkstationManager = WorkstationManager &
  WorkstationScreenCaptureManager;
import type { WorkstationDirectory } from "./profile.js";
