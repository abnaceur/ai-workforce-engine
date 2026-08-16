import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import {
  DEFAULT_WORKER_WORKSTATION_PROFILE,
  WORKSTATION_IMAGE,
} from "@1122/workstation-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const suffix = `${process.pid}-${randomUUID().slice(0, 8)}`;
const image = `${WORKSTATION_IMAGE}-integration-${suffix}`;
const firstContainer = `workstation-image-test-a-${suffix}`;
const secondContainer = `workstation-image-test-b-${suffix}`;
const volume = `workstation-image-test-${suffix}`;

async function docker(...args: string[]): Promise<string> {
  const { stdout } = await execute("docker", args, {
    env: { ...process.env, BUILDX_BUILDER: "default" },
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

async function waitUntilHealthy(container: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const status = await docker(
      "inspect",
      "--format",
      "{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}",
      container,
    );
    if (status === "healthy") return;
    if (status === "unhealthy")
      throw new Error(`Workstation container ${container} is unhealthy`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Workstation container ${container} did not become healthy`);
}

async function start(container: string): Promise<void> {
  await docker(
    "run",
    "--detach",
    "--rm",
    "--name",
    container,
    "--mount",
    `type=volume,source=${volume},target=/workspace`,
    image,
  );
  await waitUntilHealthy(container);
}

async function stop(container: string): Promise<void> {
  await execute("docker", ["stop", "--time", "0", container]).catch(
    () => undefined,
  );
}

beforeAll(async () => {
  await docker("volume", "create", volume);
  await docker(
    "build",
    "--quiet",
    "--tag",
    image,
    "--file",
    "docker/workstation/Dockerfile",
    "docker/workstation",
  );
  await start(firstContainer);
}, 900_000);

afterAll(async () => {
  await stop(firstContainer);
  await stop(secondContainer);
  await execute("docker", ["volume", "rm", "--force", volume]).catch(
    () => undefined,
  );
  await execute("docker", ["image", "rm", "--force", image]).catch(
    () => undefined,
  );
}, 60_000);

describe("dedicated worker workstation image", () => {
  it("matches the typed image contract and runs as the worker identity", async () => {
    const inspected = JSON.parse(
      await docker("image", "inspect", image),
    ) as Array<{
      Config: {
        User: string;
        WorkingDir: string;
        Env: string[];
        Labels: Record<string, string>;
        Volumes: Record<string, object>;
      };
    }>;
    const imageConfig = inspected[0]?.Config;

    expect(DEFAULT_WORKER_WORKSTATION_PROFILE.image).toBe(WORKSTATION_IMAGE);
    expect(imageConfig).toMatchObject({
      User: "worker:worker",
      WorkingDir: "/workspace",
      Labels: { "ai.1122.workstation.contract": "1" },
      Volumes: { "/workspace": {} },
    });
    expect(imageConfig?.Env).toEqual(
      expect.arrayContaining([
        "HOME=/home/worker",
        "WORKSPACE=/workspace",
        "CHROME_BIN=/usr/bin/chromium",
        "DISPLAY=:1122",
        "WORKSTATION_SCREEN_WIDTH=1280",
        "WORKSTATION_SCREEN_HEIGHT=720",
        "WORKSPACE_DIRECTORIES=inbox:current:output:archive",
      ]),
    );
    expect(
      await docker(
        "exec",
        firstContainer,
        "sh",
        "-c",
        'printf \'%s:%s:%s:%s\' "$(id -u)" "$(id -g)" "$HOME" "$PWD"',
      ),
    ).toBe("1122:1122:/home/worker:/workspace");
  });

  it("materializes the canonical workspace layout on a persistent volume", async () => {
    expect(
      await docker(
        "exec",
        firstContainer,
        "sh",
        "-c",
        "for path in inbox current output archive; do test -d /workspace/$path && test -w /workspace/$path || exit 1; done; printf ready",
      ),
    ).toBe("ready");
  });

  it("contains the required terminal, Git, browser, media, Node, and Codex runtimes", async () => {
    const output = await docker(
      "exec",
      firstContainer,
      "sh",
      "-c",
      [
        "bash --version | head -n 1",
        "git --version",
        "chromium --version",
        "ffmpeg -version | head -n 1",
        "node --version",
        "npm --version",
        "codex --version",
        "command -v Xvfb && printf 'xvfb-ready\\n'",
        "test -S /tmp/.X11-unix/X1122 && printf 'display-ready\\n'",
      ].join("; "),
    );
    expect(output).toContain("GNU bash");
    expect(output).toContain("git version");
    expect(output).toContain("Chromium");
    expect(output).toContain("ffmpeg version");
    expect(output).toContain("v22.18.0");
    expect(output).toContain("codex-cli 0.147.0");
    expect(output).toContain("xvfb-ready");
    expect(output).toContain("display-ready");
  });

  it("cannot write to the image root and does not expose the Docker host", async () => {
    await expect(
      execute("docker", ["exec", firstContainer, "touch", "/host-escape"]),
    ).rejects.toMatchObject({ code: 1 });
    expect(
      await docker(
        "exec",
        firstContainer,
        "sh",
        "-c",
        "test ! -e /var/run/docker.sock && printf isolated",
      ),
    ).toBe("isolated");
  });

  it("persists the worker workspace across container replacement", async () => {
    await docker(
      "exec",
      firstContainer,
      "sh",
      "-c",
      "printf persistent > /workspace/proof.txt",
    );
    await stop(firstContainer);
    await start(secondContainer);

    expect(
      await docker("exec", secondContainer, "cat", "/workspace/proof.txt"),
    ).toBe("persistent");
    expect(
      await docker(
        "exec",
        secondContainer,
        "stat",
        "-c",
        "%u:%g",
        "/workspace/proof.txt",
      ),
    ).toBe("1122:1122");
    expect(
      await docker(
        "exec",
        secondContainer,
        "stat",
        "-c",
        "%u:%g:%a",
        "/workspace",
      ),
    ).toBe("1122:1122:700");
  }, 30_000);
});
