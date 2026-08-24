import { execFile } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type {
  MeetingScreenFrame,
  MeetingScreenFrameProvider,
  MeetingProviderOperationContext,
  ProviderMeetingConnection,
} from "@1122/meeting-protocol";
import {
  JitsiMeetingProvider,
  PlaywrightJitsiBrowserRuntime,
  type JitsiMeetingMetadata,
} from "@1122/jitsi-adapter";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const fixture = resolve("tests/fixtures/jitsi/docker-compose.yml");
const project = `workforce-jitsi-${process.pid}-${randomUUID().slice(0, 8)}`;
const httpsPort = randomInt(24_000, 29_000);
const udpPort = randomInt(30_000, 35_000);
const origin = `https://127.0.0.1:${httpsPort}`;
let configDirectory = "";
let environment: NodeJS.ProcessEnv;

async function compose(...args: string[]): Promise<string> {
  const { stdout } = await execute(
    "docker",
    ["compose", "--project-name", project, "--file", fixture, ...args],
    { env: environment, maxBuffer: 20 * 1024 * 1024 },
  );
  return stdout.trim();
}

async function waitForJitsi(): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const ready = await new Promise<boolean>((resolveReady) => {
      const probe = request(
        `${origin}/external_api.js`,
        { method: "GET", rejectUnauthorized: false },
        (response) => {
          response.resume();
          resolveReady(response.statusCode === 200);
        },
      );
      probe.once("error", () => resolveReady(false));
      probe.setTimeout(2_000, () => {
        probe.destroy();
        resolveReady(false);
      });
      probe.end();
    });
    if (ready) return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
  }
  throw new Error("Controlled Jitsi web service did not become ready");
}

async function waitForOperationalBridge(): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const metrics = await compose(
      "exec",
      "--no-TTY",
      "jicofo",
      "curl",
      "-fsS",
      "http://127.0.0.1:8888/metrics",
    ).catch(() => "");
    if (
      /^jitsi_jicofo_bridge_selector_bridge_count_operational 1(?:\.0)?$/m.test(
        metrics,
      )
    )
      return;
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
  }
  throw new Error("Controlled Jitsi bridge did not become operational");
}

async function eventuallyMetadata(
  provider: JitsiMeetingProvider,
  meetingId: string,
  workerId: string,
  predicate: (value: JitsiMeetingMetadata) => boolean,
): Promise<JitsiMeetingMetadata> {
  const deadline = Date.now() + 60_000;
  let latest: JitsiMeetingMetadata | undefined;
  while (Date.now() < deadline) {
    latest = await provider.getMeetingMetadata(meetingId, workerId);
    if (predicate(latest)) return latest;
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  }
  throw new Error(
    `Jitsi metadata condition was not met: ${JSON.stringify(latest)}`,
  );
}

function context(
  meetingId: string,
  workerId: string,
  connection: ProviderMeetingConnection,
): MeetingProviderOperationContext {
  return {
    meetingId,
    workerId,
    connection,
    signal: new AbortController().signal,
  };
}

beforeAll(async () => {
  configDirectory = await mkdtemp(`${tmpdir()}/1122-jitsi-`);
  await Promise.all(
    [
      "web/crontabs",
      "transcripts",
      "prosody/config",
      "prosody/prosody-plugins-custom",
      "jicofo",
      "jvb",
    ].map((directory) =>
      mkdir(resolve(configDirectory, directory), { recursive: true }),
    ),
  );
  environment = {
    ...process.env,
    CONFIG: configDirectory,
    JITSI_TEST_HTTPS_PORT: String(httpsPort),
    JITSI_TEST_UDP_PORT: String(udpPort),
    JICOFO_AUTH_PASSWORD: randomUUID().replaceAll("-", ""),
    JVB_AUTH_PASSWORD: randomUUID().replaceAll("-", ""),
  };
  await compose("up", "--detach", "--wait", "--wait-timeout", "120");
  await waitForJitsi();
  await waitForOperationalBridge();
}, 180_000);

afterAll(async () => {
  if (environment)
    await compose("down", "--volumes", "--remove-orphans").catch(
      () => undefined,
    );
  if (configDirectory) {
    await execute(
      "docker",
      [
        "run",
        "--rm",
        "--entrypoint",
        "chmod",
        "--volume",
        `${configDirectory}:/cleanup`,
        "jitsi/web:stable-10978",
        "-R",
        "a+rwX",
        "/cleanup",
      ],
      { maxBuffer: 10 * 1024 * 1024 },
    ).catch(() => undefined);
    await rm(configDirectory, { recursive: true, force: true });
  }
}, 60_000);

describe("Jitsi adapter against a controlled Jitsi deployment", () => {
  it("joins two participants, exchanges audio/video, exposes metadata, and leaves", async () => {
    const runtimeOptions = {
      headless: true,
      ignoreHTTPSErrors: true,
      joinTimeoutMs: 90_000,
    } as const;
    const shareFrame: MeetingScreenFrame = {
      mediaType: "image/png",
      width: 1280,
      height: 720,
      contentBase64:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      capturedAt: new Date().toISOString(),
    };
    const screenFrames: MeetingScreenFrameProvider = {
      open: async () => {
        let closed = false;
        return {
          read: async (signal) => {
            if (closed || signal.aborted)
              throw new DOMException("aborted", "AbortError");
            await new Promise((resolveWait) => setTimeout(resolveWait, 100));
            if (closed || signal.aborted)
              throw new DOMException("aborted", "AbortError");
            return shareFrame;
          },
          close: async () => {
            closed = true;
          },
        };
      },
    };
    const mounir = new JitsiMeetingProvider({
      runtime: new PlaywrightJitsiBrowserRuntime({
        ...runtimeOptions,
        screenCaptureAllowed: true,
        screenFrameProvider: screenFrames,
      }),
      allowedOrigins: [origin],
      allowedScreenSources: ["workstation"],
    });
    const operator = new JitsiMeetingProvider({
      runtime: new PlaywrightJitsiBrowserRuntime(runtimeOptions),
      allowedOrigins: [origin],
    });
    const room = `feature50-${randomUUID().slice(0, 8)}`;
    const mounirConnection = await mounir.join(
      {
        meetingId: "meeting-mounir",
        workerId: "worker-mounir",
        meetingUrl: `${origin}/${room}`,
        displayName: "Mounir",
      },
      new AbortController().signal,
    );
    const operatorConnection = await operator.join(
      {
        meetingId: "meeting-operator",
        workerId: "worker-operator",
        meetingUrl: `${origin}/${room}`,
        displayName: "Operator",
      },
      new AbortController().signal,
    );
    const mounirContext = context(
      "meeting-mounir",
      "worker-mounir",
      mounirConnection,
    );
    const operatorContext = context(
      "meeting-operator",
      "worker-operator",
      operatorConnection,
    );
    try {
      await Promise.all([
        mounir.unmute(mounirContext),
        operator.unmute(operatorContext),
        mounir.startCamera(mounirContext),
        operator.startCamera(operatorContext),
      ]);
      const metadata = await eventuallyMetadata(
        mounir,
        "meeting-mounir",
        "worker-mounir",
        (value) =>
          value.participants.length >= 2 &&
          value.audioAvailable &&
          value.videoAvailable &&
          !value.audioMuted &&
          !value.videoMuted,
      );
      expect(metadata).toMatchObject({
        roomName: room,
        participantId: mounirConnection.participantId,
        audioMuted: false,
        videoMuted: false,
      });
      expect(
        metadata.participants.map(({ displayName }) => displayName),
      ).toEqual(expect.arrayContaining(["Mounir", "Operator"]));
      expect(metadata.audioAvailable).toBe(true);
      expect(metadata.videoAvailable).toBe(true);
      await mounir.shareScreen(mounirContext, {
        kind: "workstation",
        sourceId: "mounir-desktop",
      });
      await expect(
        eventuallyMetadata(
          mounir,
          "meeting-mounir",
          "worker-mounir",
          (value) => value.screenSharing,
        ),
      ).resolves.toMatchObject({ screenSharing: true });
      await mounir.stopScreenShare(mounirContext);
      await expect(
        eventuallyMetadata(
          mounir,
          "meeting-mounir",
          "worker-mounir",
          (value) => !value.screenSharing,
        ),
      ).resolves.toMatchObject({ screenSharing: false });
    } finally {
      await Promise.allSettled([
        mounir.leave(mounirContext),
        operator.leave(operatorContext),
      ]);
    }
    await expect(
      mounir.getMeetingMetadata("meeting-mounir", "worker-mounir"),
    ).rejects.toMatchObject({ code: "JITSI_CONNECTION_NOT_FOUND" });
  }, 180_000);
});
