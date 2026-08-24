import type {
  MeetingProviderOperationContext,
  ProviderMeetingConnection,
} from "@1122/meeting-protocol";
import {
  JitsiAdapterError,
  JitsiMeetingProvider,
  type JitsiBrowserRuntime,
  type JitsiMeetingMetadata,
  type JitsiRuntimeConnection,
} from "@1122/jitsi-adapter";
import { describe, expect, it, vi } from "vitest";

function runtimeConnection(): JitsiRuntimeConnection {
  return {
    participantId: "participant-1",
    setAudioMuted: vi.fn(async () => undefined),
    setVideoMuted: vi.fn(async () => undefined),
    setScreenSharing: vi.fn(async () => undefined),
    getMetadata: vi.fn(
      async (): Promise<JitsiMeetingMetadata> => ({
        roomName: "room-1",
        participantId: "participant-1",
        participants: [{ id: "participant-1", displayName: "Mounir" }],
        audioMuted: true,
        videoMuted: true,
        audioAvailable: true,
        videoAvailable: true,
        screenSharing: false,
      }),
    ),
    leave: vi.fn(async () => undefined),
  };
}

function operation(
  connection: ProviderMeetingConnection,
  overrides: Partial<MeetingProviderOperationContext> = {},
): MeetingProviderOperationContext {
  return {
    meetingId: "meeting-1",
    workerId: "worker-1",
    connection,
    signal: new AbortController().signal,
    ...overrides,
  };
}

describe("Jitsi meeting provider", () => {
  it("joins and controls audio, camera, screen, metadata, and leave through the runtime", async () => {
    const session = runtimeConnection();
    const runtime: JitsiBrowserRuntime = {
      connect: vi.fn(async () => session),
    };
    const provider = new JitsiMeetingProvider({
      runtime,
      allowedOrigins: ["https://meet.example"],
      allowedScreenSources: ["presentation"],
    });
    const connection = await provider.join(
      {
        meetingId: "meeting-1",
        workerId: "worker-1",
        meetingUrl: "https://meet.example/room-1",
        displayName: "Mounir",
      },
      new AbortController().signal,
    );
    expect(connection).toMatchObject({
      externalMeetingId: "room-1",
      participantId: "participant-1",
      metadata: {
        provider: "jitsi",
        roomName: "room-1",
        origin: "https://meet.example",
      },
    });
    expect(runtime.connect).toHaveBeenCalledWith(
      expect.objectContaining({
        roomName: "room-1",
        displayName: "Mounir",
      }),
      expect.any(AbortSignal),
    );

    const context = operation(connection);
    await provider.unmute(context);
    await provider.mute(context);
    await provider.startCamera(context);
    await provider.stopCamera(context);
    await provider.shareScreen(context, {
      kind: "presentation",
      sourceId: "campaign-deck",
    });
    await provider.stopScreenShare(context);
    await expect(
      provider.getMeetingMetadata("meeting-1", "worker-1"),
    ).resolves.toMatchObject({ roomName: "room-1", audioMuted: true });
    await provider.leave(context);

    expect(session.setAudioMuted).toHaveBeenNthCalledWith(
      1,
      false,
      expect.any(AbortSignal),
    );
    expect(session.setAudioMuted).toHaveBeenNthCalledWith(
      2,
      true,
      expect.any(AbortSignal),
    );
    expect(session.setVideoMuted).toHaveBeenNthCalledWith(
      1,
      false,
      expect.any(AbortSignal),
    );
    expect(session.setVideoMuted).toHaveBeenNthCalledWith(
      2,
      true,
      expect.any(AbortSignal),
    );
    expect(session.leave).toHaveBeenCalledOnce();
    await expect(
      provider.getMeetingMetadata("meeting-1", "worker-1"),
    ).rejects.toMatchObject({ code: "JITSI_CONNECTION_NOT_FOUND" });
  });

  it("resolves opaque credentials internally without exposing them in connection metadata", async () => {
    const runtime: JitsiBrowserRuntime = {
      connect: vi.fn(async () => runtimeConnection()),
    };
    const provider = new JitsiMeetingProvider({
      runtime,
      allowedOrigins: ["https://meet.example"],
      credentialResolver: {
        resolve: vi.fn(async () => "signed-jwt-value"),
      },
    });
    const connection = await provider.join(
      {
        meetingId: "meeting-1",
        workerId: "worker-1",
        meetingUrl: "https://meet.example/room-1",
        displayName: "Mounir",
        credentialHandle: "jitsi-token-1",
      },
      new AbortController().signal,
    );
    expect(runtime.connect).toHaveBeenCalledWith(
      expect.objectContaining({ jwt: "signed-jwt-value" }),
      expect.any(AbortSignal),
    );
    expect(JSON.stringify(connection)).not.toContain("signed-jwt-value");
    expect(JSON.stringify(connection)).not.toContain("jitsi-token-1");
  });

  it("denies untrusted origins, malformed rooms, sources, and cross-worker connections", async () => {
    const session = runtimeConnection();
    const provider = new JitsiMeetingProvider({
      runtime: { connect: async () => session },
      allowedOrigins: ["https://meet.example"],
      allowedScreenSources: ["presentation"],
    });
    await expect(
      provider.join(
        {
          meetingId: "meeting-1",
          workerId: "worker-1",
          meetingUrl: "https://attacker.example/room-1",
          displayName: "Mounir",
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "JITSI_ORIGIN_DENIED" });
    await expect(
      provider.join(
        {
          meetingId: "meeting-1",
          workerId: "worker-1",
          meetingUrl: "https://meet.example/%2Funsafe",
          displayName: "Mounir",
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "JITSI_VALIDATION" });

    const connection = await provider.join(
      {
        meetingId: "meeting-1",
        workerId: "worker-1",
        meetingUrl: "https://meet.example/room-1",
        displayName: "Mounir",
      },
      new AbortController().signal,
    );
    await expect(
      provider.shareScreen(operation(connection), {
        kind: "workstation",
        sourceId: "desktop",
      }),
    ).rejects.toMatchObject({ code: "JITSI_PERMISSION_DENIED" });
    await expect(
      provider.mute(operation(connection, { workerId: "worker-2" })),
    ).rejects.toMatchObject({ code: "JITSI_CONNECTION_NOT_FOUND" });
  });

  it("redacts provider failures", async () => {
    const provider = new JitsiMeetingProvider({
      runtime: {
        connect: async () => {
          throw new Error("secret upstream URL?token=credential");
        },
      },
      allowedOrigins: ["https://meet.example"],
    });
    const error = await provider
      .join(
        {
          meetingId: "meeting-1",
          workerId: "worker-1",
          meetingUrl: "https://meet.example/room-1",
          displayName: "Mounir",
        },
        new AbortController().signal,
      )
      .catch((value: unknown) => value);
    expect(error).toBeInstanceOf(JitsiAdapterError);
    expect(error).toMatchObject({ code: "JITSI_JOIN_FAILED" });
    expect(String(error)).not.toContain("credential");
  });
});
