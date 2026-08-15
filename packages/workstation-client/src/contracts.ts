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
import type { WorkstationDirectory } from "./profile.js";
