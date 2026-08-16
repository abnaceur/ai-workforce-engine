import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import {
  MediaInboxService,
  PostgresMediaInboxRepository,
  type WorkstationMediaTranscriber,
} from "@1122/media";
import type {
  ManagedWorkstation,
  WorkstationExecRequest,
  WorkstationExecResult,
  WorkstationHealthStatus,
  WorkstationManager,
} from "@1122/workstation-client";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

const runFile = promisify(execFile);

class LocalMediaWorkstation implements WorkstationManager {
  constructor(
    private readonly root: string,
    private readonly value: ManagedWorkstation,
  ) {}
  private path(value: string): string {
    return value.startsWith("/workspace")
      ? join(this.root, value.slice("/workspace".length))
      : value;
  }
  async status(): Promise<ManagedWorkstation> {
    return this.value;
  }
  async health(): Promise<WorkstationHealthStatus> {
    return "healthy";
  }
  async exec(request: WorkstationExecRequest): Promise<WorkstationExecResult> {
    const started = performance.now();
    try {
      const [command, ...args] = request.command;
      if (!command) throw new Error("Missing command");
      const result = await runFile(
        command,
        args.map((value) => this.path(value)),
        {
          timeout: request.timeoutMs,
          maxBuffer: request.maxOutputBytes,
          encoding: "utf8",
        },
      );
      return {
        exitCode: 0,
        stdout: result.stdout,
        stderr: result.stderr,
        durationMs: performance.now() - started,
        timedOut: false,
      };
    } catch (error) {
      const value = error as {
        code?: number | string;
        stdout?: string;
        stderr?: string;
        killed?: boolean;
      };
      return {
        exitCode: typeof value.code === "number" ? value.code : 1,
        stdout: value.stdout ?? "",
        stderr: value.stderr ?? String(error),
        durationMs: performance.now() - started,
        timedOut: Boolean(value.killed),
      };
    }
  }
  create(): Promise<ManagedWorkstation> {
    throw new Error("not used");
  }
  start(): Promise<ManagedWorkstation> {
    throw new Error("not used");
  }
  stop(): Promise<ManagedWorkstation> {
    throw new Error("not used");
  }
  restart(): Promise<ManagedWorkstation> {
    throw new Error("not used");
  }
  destroy(): Promise<void> {
    throw new Error("not used");
  }
  writeFile(): Promise<void> {
    throw new Error("not used");
  }
  readFile(): Promise<never> {
    throw new Error("not used");
  }
  readLogs(): Promise<string> {
    throw new Error("not used");
  }
}

describe("Mounir video inbox with real ffmpeg", () => {
  let source: DataSource | undefined;
  let containerName: string | undefined;
  let root: string | undefined;
  let workerId = "";
  let workstationId = "";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "1122-media-inbox-"));
    await Promise.all([
      mkdir(join(root, "media/incoming"), { recursive: true }),
      mkdir(join(root, "media/processed"), { recursive: true }),
    ]);
    await runFile("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=320x180:r=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=16000",
      "-t",
      "4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      join(root, "media/incoming/lesson.mp4"),
    ]);
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 4,
    } satisfies DatabaseConfig);
    await migrateDatabase(source);
    const seed = await seedSystemData(source);
    const workers = (await source.query(
      `INSERT INTO workers(slug,name,role,domain_id,runtime_profile_id,status)
       VALUES('media-mounir','Mounir','Digital Marketing Agent',$1,'codex-default','ready') RETURNING id`,
      [seed.digitalMarketingDomainId],
    )) as Array<{ id: string }>;
    workerId = workers[0]?.id ?? "";
    const workstations = (await source.query(
      `INSERT INTO workstations(worker_id,profile_id,status)
       VALUES($1,'linux-media','running') RETURNING id`,
      [workerId],
    )) as Array<{ id: string }>;
    workstationId = workstations[0]?.id ?? "";
  }, 120_000);

  afterAll(async () => {
    if (source?.isInitialized) await source.destroy();
    await stopTestPostgres(containerName);
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("detects, inspects, transcribes, clips, captions, and queues approval", async () => {
    if (!source || !root) throw new Error("Test is not initialized");
    const managed: ManagedWorkstation = {
      id: workstationId,
      workerId,
      profileId: "linux-media",
      containerId: "local-media-test",
      workspaceVolume: "local-media-test",
      workspaceDirectories: [
        "inbox",
        "current",
        "output",
        "archive",
        "media/incoming",
        "media/processed",
      ],
      status: "running",
      health: "healthy",
      resourceLimits: {
        cpus: 2,
        memoryBytes: 1_073_741_824,
        pids: 128,
        workspaceBytes: 2_147_483_648,
      },
    };
    const transcriber: WorkstationMediaTranscriber = {
      async transcribe() {
        return {
          text: "1122 can turn this AI education lesson into a concise short.",
          segments: [
            {
              text: "1122 can turn this AI education lesson into a concise short.",
              startMs: 0,
              endMs: 3_000,
              confidence: 0.95,
            },
          ],
        };
      },
    };
    const service = new MediaInboxService(
      new LocalMediaWorkstation(root, managed),
      new PostgresMediaInboxRepository(source),
      transcriber,
    );
    const first = await service.scan(workstationId, workerId);
    expect(first).toHaveLength(1);
    expect(first[0]?.probe).toMatchObject({
      videoCodec: "h264",
      width: 320,
      height: 180,
    });
    expect((await service.scan(workstationId, workerId))[0]?.id).toBe(
      first[0]?.id,
    );
    const processed = await service.processLongVideo(
      workerId,
      first[0]?.id ?? "",
    );
    expect(processed.item.status).toBe("approval_required");
    expect(processed.shorts).toHaveLength(1);
    await expect(
      stat(
        join(
          root,
          processed.shorts[0]?.path.replace("/workspace/", "") ?? "missing",
        ),
      ),
    ).resolves.toMatchObject({ size: expect.any(Number) });
    expect(
      await source.query(
        `SELECT title,caption FROM media_short_outputs WHERE media_item_id=$1`,
        [processed.item.id],
      ),
    ).toEqual([
      {
        title: "1122 can turn this AI education lesson into a concise short.",
        caption: "1122 can turn this AI education lesson into a concise short.",
      },
    ]);
  }, 30_000);
});
