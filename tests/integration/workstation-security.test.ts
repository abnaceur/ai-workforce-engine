import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import {
  createWorkstationProfile,
  DEFAULT_WORKSTATION_SECURITY_POLICY,
} from "@1122/workstation-client";
import {
  DockerCliRunner,
  DockerWorkstationManager,
} from "@1122/workstation-manager";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const suffix = `${process.pid}-${randomUUID().slice(0, 8)}`;
const image = `1122/worker-workstation:0.1.0-security-${suffix}`;
const firstId = randomUUID();
const secondId = randomUUID();
const firstWorker = randomUUID();
const secondWorker = randomUUID();
const profile = createWorkstationProfile({
  id: "security-integration-v1",
  image,
  capabilities: ["filesystem", "terminal"],
  approvedTools: ["filesystem", "terminal"],
});
const manager = new DockerWorkstationManager({
  runner: new DockerCliRunner(),
  profiles: [profile],
  healthTimeoutMs: 30_000,
});

async function docker(...args: string[]): Promise<string> {
  const { stdout } = await execute("docker", args, {
    env: { ...process.env, BUILDX_BUILDER: "default" },
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

beforeAll(async () => {
  process.env.PLATFORM_TEST_SECRET = "must-never-reach-a-workstation";
  await docker(
    "build",
    "--quiet",
    "--tag",
    image,
    "--file",
    "docker/workstation/Dockerfile",
    "docker/workstation",
  );
  await manager.create({
    workstationId: firstId,
    workerId: firstWorker,
    profileId: profile.id,
    resourceLimits: {
      cpus: 0.5,
      memoryBytes: 268_435_456,
      pids: 32,
      workspaceBytes: 2_097_152,
    },
  });
  await manager.create({
    workstationId: secondId,
    workerId: secondWorker,
    profileId: profile.id,
    resourceLimits: {
      cpus: 0.5,
      memoryBytes: 268_435_456,
      pids: 32,
      workspaceBytes: 2_097_152,
    },
  });
  await Promise.all([manager.start(firstId), manager.start(secondId)]);
}, 900_000);

afterAll(async () => {
  delete process.env.PLATFORM_TEST_SECRET;
  await Promise.all([
    manager
      .destroy({ workstationId: firstId, retainWorkspace: false })
      .catch(() => undefined),
    manager
      .destroy({ workstationId: secondId, retainWorkspace: false })
      .catch(() => undefined),
  ]);
  await execute("docker", ["image", "rm", "--force", image]).catch(
    () => undefined,
  );
}, 60_000);

describe("worker workstation isolation", () => {
  it("applies the complete container hardening and resource policy", async () => {
    const workstation = await manager.status(firstId);
    const inspected = JSON.parse(
      await docker("inspect", workstation.containerId),
    ) as Array<{
      AppArmorProfile: string;
      Config: { User: string; Env: string[] };
      HostConfig: {
        ReadonlyRootfs: boolean;
        NetworkMode: string;
        IpcMode: string;
        CapDrop: string[];
        SecurityOpt: string[];
        NanoCpus: number;
        Memory: number;
        PidsLimit: number;
        ShmSize: number;
        Tmpfs: Record<string, string>;
        Ulimits: Array<{ Name: string; Soft: number; Hard: number }>;
      };
    }>;
    const container = inspected[0];

    expect(workstation.resourceLimits).toEqual({
      cpus: 0.5,
      memoryBytes: 268_435_456,
      pids: 32,
      workspaceBytes: 2_097_152,
    });
    expect(container?.Config.User).toBe("1122:1122");
    expect(container?.Config.Env).toContain("WORKSPACE_QUOTA_BYTES=2097152");
    expect(container?.HostConfig).toMatchObject({
      ReadonlyRootfs:
        DEFAULT_WORKSTATION_SECURITY_POLICY.readOnlyRootFilesystem,
      NetworkMode: DEFAULT_WORKSTATION_SECURITY_POLICY.networkMode,
      IpcMode: DEFAULT_WORKSTATION_SECURITY_POLICY.ipcMode,
      CapDrop: ["ALL"],
      NanoCpus: 500_000_000,
      Memory: 268_435_456,
      PidsLimit: 32,
      ShmSize: 67_108_864,
    });
    expect(container?.HostConfig.SecurityOpt).toContain(
      "no-new-privileges:true",
    );
    expect(container?.HostConfig.Tmpfs).toMatchObject({
      "/tmp": expect.stringContaining("size=67108864"),
      "/home/worker": expect.stringContaining("size=67108864"),
    });
    expect(container?.HostConfig.Ulimits).toEqual(
      expect.arrayContaining([
        { Name: "fsize", Soft: 2_097_152, Hard: 2_097_152 },
      ]),
    );
    expect(container?.AppArmorProfile).toBe("docker-default");

    const kernel = await manager.exec({
      workstationId: firstId,
      command: [
        "sh",
        "-c",
        "awk '/^(CapEff|NoNewPrivs|Seccomp):/ {printf \"%s=%s \", $1, $2}' /proc/self/status",
      ],
    });
    expect(kernel.stdout).toContain("CapEff:=0000000000000000");
    expect(kernel.stdout).toContain("NoNewPrivs:=1");
    expect(kernel.stdout).toContain("Seccomp:=2");
  }, 30_000);

  it("blocks host writes, Docker access, host secrets, and external networking", async () => {
    const boundary = await manager.exec({
      workstationId: firstId,
      command: [
        "sh",
        "-c",
        [
          "test ! -e /var/run/docker.sock",
          "test ! -e /home/abn/project/1122/1122-ai-workforce-engine",
          'test -z "${PLATFORM_TEST_SECRET:-}"',
          'test -z "$(command -v docker || true)"',
          'test "$(find /sys/class/net -mindepth 1 -maxdepth 1 | wc -l)" -eq 1',
          "! touch /host-write",
          "touch /workspace/allowed-write",
        ].join(" && "),
      ],
    });
    expect(boundary).toMatchObject({ exitCode: 0, timedOut: false });

    const network = await manager.exec({
      workstationId: firstId,
      command: [
        "node",
        "-e",
        "const n=require('net');const s=n.connect({host:'1.1.1.1',port:80});s.on('connect',()=>{console.log('connected');process.exit(2)});s.on('error',e=>{console.log(e.code);process.exit(0)});setTimeout(()=>process.exit(3),1000)",
      ],
      timeoutMs: 2_000,
    });
    expect(network.exitCode).toBe(0);
    expect(network.stdout).not.toContain("connected");
  }, 30_000);

  it("keeps worker workspaces and container identities separate", async () => {
    await manager.writeFile({
      workstationId: firstId,
      path: "/workspace/worker-a.txt",
      contentBase64: Buffer.from("only-worker-a").toString("base64"),
    });
    await manager.writeFile({
      workstationId: secondId,
      path: "/workspace/worker-b.txt",
      contentBase64: Buffer.from("only-worker-b").toString("base64"),
    });
    const first = await manager.status(firstId);
    const second = await manager.status(secondId);
    expect(first.containerId).not.toBe(second.containerId);
    expect(first.workspaceVolume).not.toBe(second.workspaceVolume);
    await expect(
      manager.readFile({
        workstationId: firstId,
        path: "/workspace/worker-b.txt",
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_FILE_READ_FAILED" });
    await expect(
      manager.readFile({
        workstationId: secondId,
        path: "/workspace/worker-a.txt",
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_FILE_READ_FAILED" });
    expect(
      await manager.exec({
        workstationId: firstId,
        command: ["cat", "/workspace/worker-a.txt"],
      }),
    ).toMatchObject({ exitCode: 0, stdout: "only-worker-a" });
  }, 30_000);

  it("enforces process and workspace quotas", async () => {
    const processes = await manager.exec({
      workstationId: firstId,
      command: [
        "sh",
        "-c",
        'printf \'%s/%s\' "$(cat /sys/fs/cgroup/pids.current)" "$(cat /sys/fs/cgroup/pids.max)"',
      ],
    });
    expect(processes.exitCode).toBe(0);
    const [currentPids, maximumPids] = processes.stdout.split("/").map(Number);
    expect(maximumPids).toBe(32);
    expect(currentPids).toBeGreaterThan(0);
    expect(currentPids).toBeLessThanOrEqual(maximumPids ?? 0);

    await expect(
      manager.writeFile({
        workstationId: firstId,
        path: "/workspace/too-large.bin",
        contentBase64: Buffer.alloc(3_000_000).toString("base64"),
      }),
    ).rejects.toMatchObject({ code: "WORKSTATION_DISK_QUOTA" });

    const disk = await manager.exec({
      workstationId: secondId,
      command: [
        "dd",
        "if=/dev/zero",
        "of=/workspace/quota.bin",
        "bs=1048576",
        "count=4",
      ],
      timeoutMs: 10_000,
    });
    expect(disk.exitCode).not.toBe(0);
  }, 30_000);
});
