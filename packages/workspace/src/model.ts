import { posix } from "node:path";
import { WORKSTATION_DIRECTORY_CATALOG } from "@1122/workstation-client";

export const WORKSPACE_FILE_CREATOR_TYPES = [
  "operator",
  "worker",
  "tool",
  "system",
  "external",
] as const;

export type WorkspaceFileCreatorType =
  (typeof WORKSPACE_FILE_CREATOR_TYPES)[number];

export interface WorkspaceFileCreator {
  readonly type: WorkspaceFileCreatorType;
  readonly id: string;
}

export interface WorkspaceFileMetadata {
  readonly id: string;
  readonly workerId: string;
  readonly taskId?: string;
  readonly path: string;
  readonly creator: WorkspaceFileCreator;
  readonly source: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface RegisterWorkspaceFileInput {
  readonly workerId: string;
  readonly taskId?: string;
  readonly path: string;
  readonly creator: WorkspaceFileCreator;
  readonly source: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export class WorkspaceFileError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceFileError";
  }
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MEDIA_TYPE =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const SHA256 = /^[a-f0-9]{64}$/;

export function validateWorkspaceFileInput(
  input: RegisterWorkspaceFileInput,
): void {
  if (!UUID.test(input.workerId) || (input.taskId && !UUID.test(input.taskId)))
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_VALIDATION",
      "Workspace file references are invalid",
    );
  if (
    !WORKSPACE_FILE_CREATOR_TYPES.includes(input.creator.type) ||
    !input.creator.id.trim() ||
    input.creator.id.length > 200 ||
    !input.source.trim() ||
    input.source.length > 500
  )
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_VALIDATION",
      "Workspace file provenance is invalid",
    );
  if (!MEDIA_TYPE.test(input.mediaType) || !SHA256.test(input.sha256))
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_VALIDATION",
      "Workspace file content metadata is invalid",
    );
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 0)
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_VALIDATION",
      "Workspace file size is invalid",
    );
  if (
    input.metadata !== undefined &&
    (typeof input.metadata !== "object" ||
      input.metadata === null ||
      Array.isArray(input.metadata))
  )
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_VALIDATION",
      "Workspace file metadata must be an object",
    );
  normalizeWorkspaceFilePath(input.path, WORKSTATION_DIRECTORY_CATALOG);
}

export function normalizeWorkspaceFilePath(
  rawPath: string,
  allowedDirectories: readonly string[],
): string {
  if (
    !rawPath.startsWith("/workspace/") ||
    rawPath.includes("\0") ||
    rawPath.endsWith("/") ||
    posix.normalize(rawPath) !== rawPath
  )
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_PATH_INVALID",
      "Workspace file path is invalid",
    );
  const allowed = allowedDirectories.some((directory) => {
    const root = `/workspace/${directory}`;
    return rawPath.startsWith(`${root}/`) && rawPath.length > root.length + 1;
  });
  if (!allowed)
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_PATH_INVALID",
      "Workspace file path is outside the configured layout",
    );
  return rawPath;
}
