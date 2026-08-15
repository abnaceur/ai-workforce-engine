import { createHash, randomUUID } from "node:crypto";
import type {
  ManagedWorkstation,
  WorkstationManager,
} from "@1122/workstation-client";
import {
  WorkspaceFileError,
  WorkspaceFileService,
  normalizeWorkspaceFilePath,
  validateWorkspaceFileInput,
  type ListWorkspaceFilesInput,
  type RegisterWorkspaceFileInput,
  type WorkspaceFileMetadata,
  type WorkspaceFileRepository,
} from "@1122/workspace";
import { describe, expect, it, vi } from "vitest";

const workerId = randomUUID();
const workstationId = randomUUID();
const workstation: ManagedWorkstation = {
  id: workstationId,
  workerId,
  profileId: "worker-default-v1",
  containerId: "container",
  workspaceVolume: "volume",
  workspaceDirectories: ["inbox", "current", "output", "archive"],
  status: "running",
  health: "healthy",
  resourceLimits: {
    cpus: 1,
    memoryBytes: 268_435_456,
    pids: 64,
    workspaceBytes: 5_368_709_120,
  },
};

class MemoryWorkspaceFileRepository implements WorkspaceFileRepository {
  readonly files = new Map<string, WorkspaceFileMetadata>();

  async register(input: RegisterWorkspaceFileInput) {
    validateWorkspaceFileInput(input);
    const now = new Date();
    const file: WorkspaceFileMetadata = Object.freeze({
      id: randomUUID(),
      ...input,
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    });
    this.files.set(file.id, file);
    return file;
  }

  async findById(requestedWorkerId: string, id: string) {
    const file = this.files.get(id);
    return file?.workerId === requestedWorkerId ? file : undefined;
  }

  async findByPath(requestedWorkerId: string, path: string) {
    return [...this.files.values()].find(
      (file) => file.workerId === requestedWorkerId && file.path === path,
    );
  }

  async list(input: ListWorkspaceFilesInput) {
    return [...this.files.values()].filter(
      (file) =>
        file.workerId === input.workerId &&
        (input.taskId === undefined || file.taskId === input.taskId),
    );
  }

  async remove(requestedWorkerId: string, id: string) {
    const file = await this.findById(requestedWorkerId, id);
    return file ? this.files.delete(id) : false;
  }
}

function manager(
  overrides: Partial<WorkstationManager> = {},
): WorkstationManager {
  const content = Buffer.from("hello workspace").toString("base64");
  return {
    create: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    restart: vi.fn(),
    destroy: vi.fn(),
    status: vi.fn(async () => workstation),
    health: vi.fn(async () => "healthy" as const),
    exec: vi.fn(),
    writeFile: vi.fn(async () => undefined),
    readFile: vi.fn(async () => ({
      path: "/workspace/inbox/brief.txt",
      contentBase64: content,
      size: Buffer.byteLength("hello workspace"),
    })),
    readLogs: vi.fn(),
    ...overrides,
  };
}

describe("worker workspace files", () => {
  it("normalizes only files within the configured workspace layout", () => {
    expect(
      normalizeWorkspaceFilePath("/workspace/inbox/brief.txt", ["inbox"]),
    ).toBe("/workspace/inbox/brief.txt");
    expect(() =>
      normalizeWorkspaceFilePath("/workspace/media/incoming/video.mp4", [
        "inbox",
      ]),
    ).toThrowError(WorkspaceFileError);
    expect(() =>
      normalizeWorkspaceFilePath("/workspace/inbox/../output/leak.txt", [
        "inbox",
        "output",
      ]),
    ).toThrowError(WorkspaceFileError);
  });

  it("writes a file with complete immutable provenance and verifies it on read", async () => {
    const repository = new MemoryWorkspaceFileRepository();
    const workstationManager = manager();
    const service = new WorkspaceFileService(workstationManager, repository);
    const contentBase64 = Buffer.from("hello workspace").toString("base64");
    const file = await service.put({
      workstationId,
      workerId,
      path: "/workspace/inbox/brief.txt",
      contentBase64,
      creator: { type: "operator", id: "operator-1122" },
      source: "operator-upload",
      mediaType: "text/plain",
      metadata: { originalName: "brief.txt" },
    });

    expect(file).toMatchObject({
      workerId,
      path: "/workspace/inbox/brief.txt",
      creator: { type: "operator", id: "operator-1122" },
      source: "operator-upload",
      mediaType: "text/plain",
      sizeBytes: 15,
      sha256: createHash("sha256").update("hello workspace").digest("hex"),
      metadata: { originalName: "brief.txt" },
    });
    expect(workstationManager.writeFile).toHaveBeenCalledWith({
      workstationId,
      path: "/workspace/inbox/brief.txt",
      contentBase64,
    });
    await expect(service.read(workstationId, workerId, file.id)).resolves.toEqual(
      { metadata: file, contentBase64 },
    );
  });

  it("denies cross-worker and unconfigured-directory access", async () => {
    const service = new WorkspaceFileService(
      manager(),
      new MemoryWorkspaceFileRepository(),
    );
    const base = {
      workstationId,
      workerId,
      contentBase64: Buffer.from("data").toString("base64"),
      creator: { type: "worker" as const, id: workerId },
      source: "worker-task",
      mediaType: "text/plain",
    };
    await expect(
      service.put({ ...base, workerId: randomUUID(), path: "/workspace/inbox/x" }),
    ).rejects.toMatchObject({ code: "WORKSPACE_FILE_ACCESS_DENIED" });
    await expect(
      service.put({ ...base, path: "/workspace/media/incoming/x" }),
    ).rejects.toMatchObject({ code: "WORKSPACE_FILE_PATH_INVALID" });
  });

  it("removes provisional metadata when the physical write fails", async () => {
    const repository = new MemoryWorkspaceFileRepository();
    const service = new WorkspaceFileService(
      manager({ writeFile: vi.fn(async () => Promise.reject(new Error("disk"))) }),
      repository,
    );
    await expect(
      service.put({
        workstationId,
        workerId,
        path: "/workspace/output/result.txt",
        contentBase64: Buffer.from("result").toString("base64"),
        creator: { type: "tool", id: "content-writer" },
        source: "task-output",
        mediaType: "text/plain",
      }),
    ).rejects.toThrow("disk");
    expect(repository.files.size).toBe(0);
  });

  it("rejects malformed content and detects physical-file corruption", async () => {
    const repository = new MemoryWorkspaceFileRepository();
    const corruptManager = manager({
      readFile: vi.fn(async () => ({
        path: "/workspace/inbox/brief.txt",
        contentBase64: Buffer.from("changed").toString("base64"),
        size: 7,
      })),
    });
    const service = new WorkspaceFileService(corruptManager, repository);
    const input = {
      workstationId,
      workerId,
      path: "/workspace/inbox/brief.txt",
      creator: { type: "external" as const, id: "upload-1" },
      source: "upload",
      mediaType: "text/plain",
    };
    await expect(
      service.put({ ...input, contentBase64: "not base64" }),
    ).rejects.toMatchObject({ code: "WORKSPACE_FILE_CONTENT_INVALID" });
    const file = await service.put({
      ...input,
      contentBase64: Buffer.from("original").toString("base64"),
    });
    await expect(
      service.read(workstationId, workerId, file.id),
    ).rejects.toMatchObject({ code: "WORKSPACE_FILE_INTEGRITY" });
  });
});
