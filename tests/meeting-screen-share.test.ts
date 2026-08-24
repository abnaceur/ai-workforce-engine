import { randomUUID } from "node:crypto";
import type {
  MeetingScreenFrameSession,
  MeetingScreenSourceAuthorizationRequest,
} from "@1122/meeting-protocol";
import {
  MeetingScreenShareError,
  MeetingScreenTargetRegistry,
  WorkstationScreenFrameFactory,
} from "@1122/meeting-screen-share";
import type {
  CapturableWorkstationManager,
  WorkstationScreenCapture,
  WorkstationScreenStream,
} from "@1122/workstation-client";
import { describe, expect, it, vi } from "vitest";

const workerId = "worker-mounir";
const workstationId = randomUUID();
const streamId = randomUUID();
const request: MeetingScreenSourceAuthorizationRequest = {
  meetingId: "meeting-campaign",
  workerId,
  source: { kind: "workstation", sourceId: "mounir-desktop" },
};

function frame(
  overrides: Partial<WorkstationScreenCapture> = {},
): WorkstationScreenCapture {
  return {
    workstationId,
    target: "desktop",
    mediaType: "image/png",
    width: 1280,
    height: 720,
    contentBase64:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    size: 68,
    capturedAt: new Date().toISOString(),
    ...overrides,
  };
}

function workstationFixture() {
  const stream: WorkstationScreenStream = {
    id: streamId,
    workstationId,
    target: "desktop",
    framesPerSecond: 30,
    width: 1280,
    height: 720,
    framePath: `/workstations/${workstationId}/screen/streams/${streamId}/frame`,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const manager = {
    startScreenStream: vi.fn(async () => stream),
    readScreenStreamFrame: vi.fn(async () => frame()),
    stopScreenStream: vi.fn(async () => undefined),
  } as unknown as CapturableWorkstationManager;
  return { manager, stream };
}

function binding(
  factory: { open: (typeof WorkstationScreenFrameFactory.prototype)["open"] },
  classification: "shareable" | "protected" = "shareable",
) {
  return {
    target: {
      workerId,
      source: request.source,
      classification,
      enabled: true,
    },
    factory,
  } as const;
}

describe("meeting screen target registry", () => {
  it("allows only an exact enabled, shareable, worker-owned target", async () => {
    const open = vi.fn(
      async (): Promise<MeetingScreenFrameSession> => ({
        read: async () => ({
          mediaType: "image/png",
          width: 1280,
          height: 720,
          contentBase64: frame().contentBase64,
          capturedAt: new Date().toISOString(),
        }),
        close: async () => undefined,
      }),
    );
    const registry = new MeetingScreenTargetRegistry([binding({ open })]);
    await expect(registry.authorize(request)).resolves.toBe(true);
    await expect(
      registry.authorize({ ...request, workerId: "worker-other" }),
    ).resolves.toBe(false);
    await expect(
      registry.authorize({
        ...request,
        source: { ...request.source, kind: "browser" },
      }),
    ).resolves.toBe(false);
    await expect(
      registry.open(
        { ...request, workerId: "worker-other" },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "MEETING_SCREEN_TARGET_DENIED" });
    expect(open).not.toHaveBeenCalled();
    await expect(
      registry.open(request, new AbortController().signal),
    ).resolves.toMatchObject({ read: expect.any(Function) });
    expect(open).toHaveBeenCalledOnce();
  });

  it("never opens protected targets and rejects duplicate configuration", async () => {
    const open = vi.fn(async () => ({
      read: async () => {
        throw new Error("unused");
      },
      close: async () => undefined,
    }));
    const protectedRegistry = new MeetingScreenTargetRegistry([
      binding({ open }, "protected"),
    ]);
    await expect(protectedRegistry.authorize(request)).resolves.toBe(false);
    await expect(
      protectedRegistry.open(request, new AbortController().signal),
    ).rejects.toMatchObject({ code: "MEETING_SCREEN_TARGET_DENIED" });
    expect(open).not.toHaveBeenCalled();
    expect(
      () =>
        new MeetingScreenTargetRegistry([binding({ open }), binding({ open })]),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_SCREEN_CONFIG_INVALID" }),
    );
  });

  it("supports explicitly registered desktop, browser, presentation, and application sources", async () => {
    const kinds = [
      "workstation",
      "browser",
      "presentation",
      "application",
    ] as const;
    const close = vi.fn(async () => undefined);
    const bindings = kinds.map((kind) => ({
      target: {
        workerId,
        source: { kind, sourceId: `${kind}-approved` },
        classification: "shareable" as const,
        enabled: true,
      },
      factory: {
        open: async () => ({
          read: async () => ({
            mediaType: "image/png" as const,
            width: 1280,
            height: 720,
            contentBase64: frame().contentBase64,
            capturedAt: new Date().toISOString(),
          }),
          close,
        }),
      },
    }));
    const registry = new MeetingScreenTargetRegistry(bindings);
    for (const kind of kinds) {
      const source = { kind, sourceId: `${kind}-approved` };
      const sourceRequest = { ...request, source };
      await expect(registry.authorize(sourceRequest)).resolves.toBe(true);
      const session = await registry.open(
        sourceRequest,
        new AbortController().signal,
      );
      await session.close();
    }
    expect(close).toHaveBeenCalledTimes(4);
  });

  it("redacts target-factory failures", async () => {
    const registry = new MeetingScreenTargetRegistry([
      binding({
        open: async () => {
          throw new Error("secret screen service credential");
        },
      }),
    ]);
    const error = await registry
      .open(request, new AbortController().signal)
      .catch((value: unknown) => value);
    expect(error).toBeInstanceOf(MeetingScreenShareError);
    expect(error).toMatchObject({
      code: "MEETING_SCREEN_SOURCE_FAILED",
      retryable: true,
    });
    expect(String(error)).not.toContain("credential");
  });
});

describe("workstation meeting screen frames", () => {
  it("opens a bounded real workstation stream, validates frames, and stops it", async () => {
    const fixture = workstationFixture();
    const factory = new WorkstationScreenFrameFactory(fixture.manager, {
      workstationId,
      target: "desktop",
      framesPerSecond: 30,
      durationSeconds: 60,
      maxFrameBytes: 1024,
    });
    const session = await factory.open(request, new AbortController().signal);
    await expect(
      session.read(new AbortController().signal),
    ).resolves.toMatchObject({
      mediaType: "image/png",
      width: 1280,
      height: 720,
    });
    expect(fixture.manager.startScreenStream).toHaveBeenCalledWith({
      workstationId,
      target: "desktop",
      framesPerSecond: 30,
      durationSeconds: 60,
    });
    expect(fixture.manager.readScreenStreamFrame).toHaveBeenCalledWith({
      workstationId,
      streamId,
      maxBytes: 1024,
    });
    await session.close();
    await session.close();
    expect(fixture.manager.stopScreenStream).toHaveBeenCalledOnce();
  });

  it("rejects malformed or cross-workstation frames", async () => {
    const fixture = workstationFixture();
    vi.mocked(fixture.manager.readScreenStreamFrame).mockResolvedValue(
      frame({ workstationId: randomUUID() }),
    );
    const session = await new WorkstationScreenFrameFactory(fixture.manager, {
      workstationId,
      target: "desktop",
      framesPerSecond: 30,
    }).open(request, new AbortController().signal);
    await expect(
      session.read(new AbortController().signal),
    ).rejects.toMatchObject({ code: "MEETING_SCREEN_FRAME_INVALID" });
    await session.close();
  });
});
