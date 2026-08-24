import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { AddressInfo } from "node:net";
import { WorkstationScreenFrameFactory } from "@1122/meeting-screen-share";
import {
  HttpWorkstationManagerClient,
  WORKSTATION_MEDIA_DIRECTORIES,
  WORKSTATION_STANDARD_DIRECTORIES,
  createWorkstationProfile,
  type CapturableWorkstationManager,
} from "@1122/workstation-client";
import {
  createWorkstationManagerApplication,
  DockerCliRunner,
  DockerWorkstationManager,
  WorkstationManagerError,
} from "@1122/workstation-manager";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const suffix = `${process.pid}-${randomUUID().slice(0, 8)}`;
const image = `1122/worker-workstation:0.1.0-manager-${suffix}`;
const workstationId = randomUUID();
const workerId = randomUUID();
const profile = createWorkstationProfile({
  id: "manager-integration-v1",
  image,
  capabilities: [
    "filesystem",
    "terminal",
    "git",
    "browser",
    "media-processing",
    "codex-runtime",
  ],
  approvedTools: [
    "filesystem",
    "terminal",
    "git",
    "browser",
    "ffmpeg",
    "codex",
  ],
  workspaceDirectories: [
    ...WORKSTATION_STANDARD_DIRECTORIES,
    ...WORKSTATION_MEDIA_DIRECTORIES,
  ],
});
const token = "workstation-manager-integration-token-1234567890";
let manager: CapturableWorkstationManager;
let app: INestApplication | undefined;
let client: HttpWorkstationManagerClient;

async function docker(...args: string[]): Promise<string> {
  const { stdout } = await execute("docker", args, {
    env: { ...process.env, BUILDX_BUILDER: "default" },
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

beforeAll(async () => {
  await docker(
    "build",
    "--quiet",
    "--tag",
    image,
    "--file",
    "docker/workstation/Dockerfile",
    "docker/workstation",
  );
  manager = new DockerWorkstationManager({
    runner: new DockerCliRunner(),
    profiles: [profile],
    healthTimeoutMs: 30_000,
  });
  app = await createWorkstationManagerApplication(manager, {
    token,
    logger: false,
  });
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address() as AddressInfo;
  client = new HttpWorkstationManagerClient({
    baseUrl: `http://127.0.0.1:${address.port}`,
    token,
  });
}, 900_000);

afterAll(async () => {
  await app?.close();
  await manager
    ?.destroy({ workstationId, retainWorkspace: false })
    .catch(() => undefined);
  const volume = `workstation-${workstationId}-workspace`;
  await execute("docker", ["volume", "rm", "--force", volume]).catch(
    () => undefined,
  );
  await execute("docker", ["image", "rm", "--force", image]).catch(
    () => undefined,
  );
}, 60_000);

describe("dedicated workstation manager", () => {
  it("provisions, controls, recovers, executes, transfers, logs, and destroys a real workstation", async () => {
    const created = await client.create({
      workstationId,
      workerId,
      profileId: profile.id,
      resourceLimits: {
        cpus: 0.5,
        memoryBytes: 536_870_912,
        pids: 256,
      },
    });
    expect(created).toMatchObject({
      id: workstationId,
      workerId,
      profileId: profile.id,
      status: "created",
      workspaceDirectories: [
        "inbox",
        "current",
        "output",
        "archive",
        "media/incoming",
        "media/processed",
      ],
      resourceLimits: {
        cpus: 0.5,
        memoryBytes: 536_870_912,
        pids: 256,
      },
    });
    await expect(
      client.create({ workstationId, workerId, profileId: profile.id }),
    ).rejects.toMatchObject({
      status: 409,
      code: "WORKSTATION_ALREADY_EXISTS",
    });

    const started = await client.start(workstationId);
    expect(started).toMatchObject({ status: "running", health: "healthy" });
    expect(
      await client.exec({
        workstationId,
        command: [
          "sh",
          "-c",
          "test -d inbox && test -d current && test -d output && test -d archive && test -d media/incoming && test -d media/processed",
        ],
      }),
    ).toMatchObject({ exitCode: 0 });
    expect(await client.health(workstationId)).toBe("healthy");

    const screenshot = await client.captureScreen({
      workstationId,
      target: "desktop",
    });
    const screenshotBytes = Buffer.from(screenshot.contentBase64, "base64");
    expect(screenshot).toMatchObject({
      workstationId,
      target: "desktop",
      mediaType: "image/png",
      width: 1280,
      height: 720,
    });
    expect(screenshotBytes.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(screenshotBytes.readUInt32BE(16)).toBe(1280);
    expect(screenshotBytes.readUInt32BE(20)).toBe(720);
    await expect(
      manager.captureScreen({
        workstationId,
        target: "desktop",
        maxBytes: 1,
      }),
    ).rejects.toMatchObject({
      code: "WORKSTATION_CAPTURE_LIMIT_INVALID",
    });

    await client.exec({
      workstationId,
      command: [
        "sh",
        "-c",
        "nohup chromium --no-sandbox --disable-gpu --disable-dev-shm-usage --no-zygote --user-data-dir=/tmp/chromium-profile --window-size=1280,720 'data:text/html,<title>1122 Browser</title><h1>Worker Browser</h1>' >/tmp/1122-browser.log 2>&1 </dev/null &",
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(
      await client.exec({
        workstationId,
        command: ["pgrep", "-x", "chromium"],
      }),
    ).toMatchObject({ exitCode: 0 });

    const stream = await client.startScreenStream({
      workstationId,
      target: "browser",
      framesPerSecond: 10,
      durationSeconds: 30,
    });
    expect(stream).toMatchObject({
      workstationId,
      target: "browser",
      framesPerSecond: 10,
      width: 1280,
      height: 720,
    });
    expect(stream.framePath).toContain(stream.id);
    expect(
      await client.readScreenStreamFrame({
        workstationId,
        streamId: stream.id,
      }),
    ).toMatchObject({ target: "browser", mediaType: "image/png" });
    await expect(
      client.readScreenStreamFrame({
        workstationId: randomUUID(),
        streamId: stream.id,
      }),
    ).rejects.toMatchObject({
      code: "WORKSTATION_STREAM_NOT_FOUND",
    });
    await client.stopScreenStream({ workstationId, streamId: stream.id });
    await expect(
      client.readScreenStreamFrame({ workstationId, streamId: stream.id }),
    ).rejects.toMatchObject({ code: "WORKSTATION_STREAM_NOT_FOUND" });

    const meetingFrames = await new WorkstationScreenFrameFactory(client, {
      workstationId,
      target: "browser",
      framesPerSecond: 10,
      durationSeconds: 30,
    }).open(
      {
        meetingId: randomUUID(),
        workerId,
        source: { kind: "browser", sourceId: "mounir-browser" },
      },
      new AbortController().signal,
    );
    const meetingFrame = await meetingFrames.read(new AbortController().signal);
    expect(meetingFrame).toMatchObject({
      mediaType: "image/png",
      width: 1280,
      height: 720,
    });
    expect(
      Buffer.from(meetingFrame.contentBase64, "base64").subarray(0, 8),
    ).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    await meetingFrames.close();

    const expiring = await client.startScreenStream({
      workstationId,
      target: "desktop",
      durationSeconds: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 1_050));
    await expect(
      client.readScreenStreamFrame({
        workstationId,
        streamId: expiring.id,
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_STREAM_NOT_FOUND" });

    const executed = await client.exec({
      workstationId,
      command: [
        "node",
        "-e",
        "process.stdout.write(`${process.cwd()}:${process.env.WORK_ITEM}`)",
      ],
      cwd: "/workspace",
      environment: { WORK_ITEM: "integration" },
    });
    expect(executed).toMatchObject({
      exitCode: 0,
      stdout: "/workspace:integration",
      timedOut: false,
    });
    await expect(
      client.exec({
        workstationId,
        command: ["true"],
        environment: { SOCIAL_TOKEN: "must-not-enter-container" },
      }),
    ).rejects.toMatchObject({
      code: "WORKSTATION_ENVIRONMENT_INVALID",
    });
    await expect(
      client.exec({
        workstationId,
        command: ["pwd"],
        cwd: "/workspace/../../etc",
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_PATH_INVALID" });
    const timedOut = await client.exec({
      workstationId,
      command: ["sleep", "2"],
      timeoutMs: 100,
    });
    expect(timedOut.timedOut).toBe(true);

    const fileContent = Buffer.from("persistent-manager-file\n");
    await client.writeFile({
      workstationId,
      path: "/workspace/manager-proof.txt",
      contentBase64: fileContent.toString("base64"),
    });
    expect(
      await client.readFile({
        workstationId,
        path: "/workspace/manager-proof.txt",
      }),
    ).toEqual({
      path: "/workspace/manager-proof.txt",
      contentBase64: fileContent.toString("base64"),
      size: fileContent.length,
    });
    await expect(
      client.readFile({ workstationId, path: "/etc/passwd" }),
    ).rejects.toMatchObject({ code: "WORKSTATION_PATH_INVALID" });
    await client.exec({
      workstationId,
      command: ["ln", "-s", "/etc/passwd", "/workspace/passwd-link"],
    });
    await expect(
      client.readFile({
        workstationId,
        path: "/workspace/passwd-link",
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_FILE_READ_FAILED" });
    await client.exec({
      workstationId,
      command: ["ln", "-s", "/home/worker/escape", "/workspace/write-link"],
    });
    await expect(
      client.writeFile({
        workstationId,
        path: "/workspace/write-link",
        contentBase64: Buffer.from("blocked").toString("base64"),
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_FILE_WRITE_FAILED" });
    await expect(client.readLogs({ workstationId, tail: 20 })).resolves.toBe(
      "",
    );

    const restarted = await client.restart(workstationId);
    expect(restarted).toMatchObject({ status: "running", health: "healthy" });
    expect(
      Buffer.from(
        (
          await client.readFile({
            workstationId,
            path: "/workspace/manager-proof.txt",
          })
        ).contentBase64,
        "base64",
      ).toString("utf8"),
    ).toBe("persistent-manager-file\n");

    await docker("kill", restarted.containerId);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await client.status(workstationId)).status).toBe("error");

    const recoveredManager = new DockerWorkstationManager({
      runner: new DockerCliRunner(),
      profiles: [profile],
      healthTimeoutMs: 30_000,
    });
    expect((await recoveredManager.status(workstationId)).containerId).toBe(
      restarted.containerId,
    );
    expect(await recoveredManager.start(workstationId)).toMatchObject({
      status: "running",
      health: "healthy",
    });
    expect(await recoveredManager.stop(workstationId)).toMatchObject({
      status: "stopped",
    });

    const volume = created.workspaceVolume;
    await client.destroy({ workstationId });
    await expect(client.status(workstationId)).rejects.toMatchObject({
      status: 404,
      code: "WORKSTATION_NOT_FOUND",
    });
    await expect(
      execute("docker", ["volume", "inspect", volume]),
    ).rejects.toBeDefined();
  }, 180_000);

  it("rejects unauthenticated callers before reaching Docker", async () => {
    const address = app?.getHttpServer().address() as AddressInfo;
    const response = await fetch(
      `http://127.0.0.1:${address.port}/workstations/${randomUUID()}`,
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      code: "WORKSTATION_MANAGER_UNAUTHORIZED",
    });
  });

  it("rejects invalid resource limits without provisioning", async () => {
    const invalidId = randomUUID();
    await expect(
      manager.create({
        workstationId: invalidId,
        workerId,
        profileId: profile.id,
        resourceLimits: { cpus: 0 },
      }),
    ).rejects.toBeInstanceOf(WorkstationManagerError);
    expect(
      await docker(
        "ps",
        "--all",
        "--quiet",
        "--filter",
        `label=ai.1122.workstation.id=${invalidId}`,
      ),
    ).toBe("");
  });
});
