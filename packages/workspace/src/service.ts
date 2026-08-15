import { createHash } from "node:crypto";
import type { WorkstationManager } from "@1122/workstation-client";

import {
  normalizeWorkspaceFilePath,
  WorkspaceFileError,
  type WorkspaceFileCreator,
  type WorkspaceFileMetadata,
} from "./model.js";
import type { WorkspaceFileRepository } from "./repository.js";

export interface PutWorkspaceFileInput {
  readonly workstationId: string;
  readonly workerId: string;
  readonly taskId?: string;
  readonly path: string;
  readonly contentBase64: string;
  readonly creator: WorkspaceFileCreator;
  readonly source: string;
  readonly mediaType: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ReadRegisteredWorkspaceFileResult {
  readonly metadata: WorkspaceFileMetadata;
  readonly contentBase64: string;
}

function decodeBase64(value: string): Buffer {
  if (!value || value.length > 13_981_016 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value))
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_CONTENT_INVALID",
      "Workspace file content is not valid base64",
    );
  const content = Buffer.from(value, "base64");
  if (content.toString("base64") !== value)
    throw new WorkspaceFileError(
      "WORKSPACE_FILE_CONTENT_INVALID",
      "Workspace file content is not canonical base64",
    );
  return content;
}

export class WorkspaceFileService {
  constructor(
    private readonly manager: WorkstationManager,
    private readonly repository: WorkspaceFileRepository,
  ) {}

  async put(input: PutWorkspaceFileInput): Promise<WorkspaceFileMetadata> {
    const workstation = await this.manager.status(input.workstationId);
    if (workstation.workerId !== input.workerId)
      throw new WorkspaceFileError(
        "WORKSPACE_FILE_ACCESS_DENIED",
        "Workstation does not belong to the requested worker",
      );
    const path = normalizeWorkspaceFilePath(
      input.path,
      workstation.workspaceDirectories,
    );
    const content = decodeBase64(input.contentBase64);
    const registered = await this.repository.register({
      workerId: input.workerId,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      path,
      creator: input.creator,
      source: input.source,
      mediaType: input.mediaType,
      sizeBytes: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    });
    try {
      await this.manager.writeFile({
        workstationId: input.workstationId,
        path,
        contentBase64: input.contentBase64,
      });
      return registered;
    } catch (error) {
      await this.repository.remove(input.workerId, registered.id);
      throw error;
    }
  }

  async read(
    workstationId: string,
    workerId: string,
    fileId: string,
  ): Promise<ReadRegisteredWorkspaceFileResult> {
    const workstation = await this.manager.status(workstationId);
    if (workstation.workerId !== workerId)
      throw new WorkspaceFileError(
        "WORKSPACE_FILE_ACCESS_DENIED",
        "Workstation does not belong to the requested worker",
      );
    const metadata = await this.repository.findById(workerId, fileId);
    if (!metadata)
      throw new WorkspaceFileError(
        "WORKSPACE_FILE_NOT_FOUND",
        "Workspace file metadata was not found",
      );
    const file = await this.manager.readFile({
      workstationId,
      path: metadata.path,
    });
    const content = decodeBase64(file.contentBase64);
    const sha256 = createHash("sha256").update(content).digest("hex");
    if (content.length !== metadata.sizeBytes || sha256 !== metadata.sha256)
      throw new WorkspaceFileError(
        "WORKSPACE_FILE_INTEGRITY",
        "Workspace file content does not match its registered metadata",
      );
    return Object.freeze({ metadata, contentBase64: file.contentBase64 });
  }
}
