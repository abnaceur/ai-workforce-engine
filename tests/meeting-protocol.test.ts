import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  DENY_ALL_MEETING_AUTHORIZER,
  MeetingCoordinator,
  MeetingProtocolError,
  type MeetingAction,
  type MeetingAuthorizer,
  type MeetingJoinRequest,
  type MeetingProvider,
  type MeetingProviderOperationContext,
  type MeetingScreenSource,
  type ProviderMeetingConnection,
} from "../packages/meeting-protocol/src/index.js";
import { describe, expect, it, vi } from "vitest";

const request: MeetingJoinRequest = {
  meetingId: "meeting-1",
  workerId: "worker-1",
  meetingUrl: "https://meet.example/room-1?tenant=1122",
  displayName: "Mounir",
  credentialHandle: "jitsi-credential-1",
  metadata: { objective: "campaign-review" },
};

function connection(): ProviderMeetingConnection {
  return {
    id: "connection-1",
    externalMeetingId: "room-1",
    participantId: "participant-1",
    joinedAt: "2026-08-16T00:00:00.000Z",
    metadata: { room: "room-1" },
  };
}

function provider(overrides: Partial<MeetingProvider> = {}): MeetingProvider {
  return {
    descriptor: {
      id: "controlled",
      name: "Controlled meeting provider",
      capabilities: [
        "audio.receive",
        "audio.send",
        "camera.send",
        "screen.share",
        "metadata.read",
      ],
    },
    join: vi.fn(async () => connection()),
    leave: vi.fn(async () => undefined),
    mute: vi.fn(async () => undefined),
    unmute: vi.fn(async () => undefined),
    startCamera: vi.fn(async () => undefined),
    stopCamera: vi.fn(async () => undefined),
    shareScreen: vi.fn(async () => undefined),
    stopScreenShare: vi.fn(async () => undefined),
    ...overrides,
  };
}

function allow(actions: MeetingAction[] = []): MeetingAuthorizer {
  return {
    authorize: async (value) => {
      actions.push(value.action);
      return true;
    },
  };
}

function coordinator(
  meetingProvider: MeetingProvider,
  authorizer: MeetingAuthorizer = allow(),
  events: InMemoryEventBus = new InMemoryEventBus(),
  options: { joinTimeoutMs?: number; operationTimeoutMs?: number } = {},
): MeetingCoordinator {
  return new MeetingCoordinator({
    providers: [meetingProvider],
    authorizer,
    events,
    screenSourceAuthorizer: { authorize: async () => true },
    ...options,
  });
}

describe("provider-independent meeting protocol", () => {
  it("coordinates the full meeting media lifecycle through one provider contract", async () => {
    const actions: MeetingAction[] = [];
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const adapter = provider();
    const service = coordinator(adapter, allow(actions), bus);

    await expect(service.join("controlled", request)).resolves.toMatchObject({
      meetingId: "meeting-1",
      workerId: "worker-1",
      providerId: "controlled",
      status: "active",
      muted: false,
      cameraActive: false,
      externalMeetingId: "room-1",
      participantId: "participant-1",
    });
    await expect(service.mute("meeting-1", "worker-1")).resolves.toMatchObject({
      muted: true,
    });
    await expect(
      service.unmute("meeting-1", "worker-1"),
    ).resolves.toMatchObject({
      muted: false,
    });
    await expect(
      service.startCamera("meeting-1", "worker-1"),
    ).resolves.toMatchObject({ cameraActive: true });
    await expect(
      service.stopCamera("meeting-1", "worker-1"),
    ).resolves.toMatchObject({ cameraActive: false });
    const source: MeetingScreenSource = {
      kind: "presentation",
      sourceId: "campaign-deck-1",
    };
    await expect(
      service.shareScreen("meeting-1", "worker-1", source),
    ).resolves.toMatchObject({ screenSource: source });
    await expect(
      service.stopScreenShare("meeting-1", "worker-1"),
    ).resolves.not.toHaveProperty("screenSource");
    const left = await service.leave("meeting-1", "worker-1");
    expect(left).toMatchObject({ status: "left", cameraActive: false });
    expect(left.leftAt).toEqual(expect.any(String));
    await expect(service.leave("meeting-1", "worker-1")).resolves.toEqual(left);

    expect(actions).toEqual([
      "meeting.join",
      "meeting.mute",
      "meeting.unmute",
      "meeting.camera.start",
      "meeting.camera.stop",
      "meeting.screen.share",
      "meeting.screen.stop",
      "meeting.leave",
    ]);
    expect(adapter.join).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialHandle: "jitsi-credential-1",
        meetingUrl: "https://meet.example/room-1?tenant=1122",
      }),
      expect.any(AbortSignal),
    );
    expect(adapter.mute).toHaveBeenCalledOnce();
    expect(adapter.unmute).toHaveBeenCalledOnce();
    expect(adapter.startCamera).toHaveBeenCalledOnce();
    expect(adapter.stopCamera).toHaveBeenCalledOnce();
    expect(adapter.shareScreen).toHaveBeenCalledWith(
      expect.objectContaining({ meetingId: "meeting-1", workerId: "worker-1" }),
      source,
    );
    expect(adapter.stopScreenShare).toHaveBeenCalledOnce();
    expect(adapter.leave).toHaveBeenCalledOnce();
    expect(events.map(({ type }) => type)).toEqual([
      "meeting.joined",
      "meeting.screen.shared",
      "meeting.screen.stopped",
      "meeting.left",
    ]);
    expect(events[0]?.correlation).toMatchObject({
      workerId: "worker-1",
      meetingId: "meeting-1",
    });
  });

  it("denies unregistered screen targets before provider code runs", async () => {
    const adapter = provider();
    const service = new MeetingCoordinator({
      providers: [adapter],
      authorizer: allow(),
      events: new InMemoryEventBus(),
    });
    await service.join("controlled", request);
    await expect(
      service.shareScreen("meeting-1", "worker-1", {
        kind: "workstation",
        sourceId: "worker-desktop",
      }),
    ).rejects.toMatchObject({ code: "MEETING_SCREEN_SOURCE_DENIED" });
    expect(adapter.shareScreen).not.toHaveBeenCalled();
  });

  it("denies by default before provider code runs and hides cross-worker sessions", async () => {
    const adapter = provider();
    await expect(
      coordinator(adapter, DENY_ALL_MEETING_AUTHORIZER).join(
        "controlled",
        request,
      ),
    ).rejects.toMatchObject({ code: "MEETING_PERMISSION_DENIED" });
    expect(adapter.join).not.toHaveBeenCalled();

    const service = coordinator(adapter);
    await service.join("controlled", request);
    expect(() => service.get("meeting-1", "worker-2")).toThrowError(
      expect.objectContaining({ code: "MEETING_NOT_FOUND" }),
    );
    await expect(service.mute("meeting-1", "worker-2")).rejects.toMatchObject({
      code: "MEETING_NOT_FOUND",
    });
    expect(adapter.mute).not.toHaveBeenCalled();
  });

  it("validates providers, URLs, metadata, connection responses, and capabilities", async () => {
    expect(
      () =>
        new MeetingCoordinator({
          providers: [provider(), provider()],
          authorizer: allow(),
          events: new InMemoryEventBus(),
        }),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_PROVIDER_DUPLICATE" }),
    );

    const service = coordinator(provider());
    await expect(
      service.join("controlled", {
        ...request,
        meetingUrl: "https://user:secret@meet.example/room",
      }),
    ).rejects.toMatchObject({ code: "MEETING_VALIDATION" });
    await expect(
      service.join("controlled", {
        ...request,
        metadata: { objective: "unsafe\nmetadata" },
      }),
    ).rejects.toMatchObject({ code: "MEETING_VALIDATION" });

    const invalidResponse = coordinator(
      provider({
        join: async () => ({ ...connection(), participantId: "" }),
      }),
    );
    await expect(
      invalidResponse.join("controlled", request),
    ).rejects.toMatchObject({ code: "MEETING_PROVIDER_RESPONSE" });

    const limited = coordinator(
      provider({
        descriptor: {
          id: "controlled",
          name: "Metadata only",
          capabilities: ["metadata.read"],
        },
      }),
    );
    await limited.join("controlled", request);
    await expect(limited.mute("meeting-1", "worker-1")).rejects.toMatchObject({
      code: "MEETING_CAPABILITY_UNSUPPORTED",
    });
  });

  it("aborts timed-out joins, releases the join lock, and redacts provider errors", async () => {
    let aborted = false;
    const hanging = provider({
      join: (_input, signal) =>
        new Promise<ProviderMeetingConnection>(() => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
        }),
    });
    const service = coordinator(hanging, allow(), new InMemoryEventBus(), {
      joinTimeoutMs: 100,
    });
    await expect(service.join("controlled", request)).rejects.toMatchObject({
      code: "MEETING_JOIN_TIMEOUT",
      retryable: true,
    });
    expect(aborted).toBe(true);
    await expect(service.join("controlled", request)).rejects.toMatchObject({
      code: "MEETING_JOIN_TIMEOUT",
    });

    const failing = coordinator(
      provider({
        join: async () => {
          throw new Error("provider secret and internal room token");
        },
      }),
    );
    const error = await failing
      .join("controlled", request)
      .catch((value: unknown) => value);
    expect(error).toBeInstanceOf(MeetingProtocolError);
    expect(error).toMatchObject({
      code: "MEETING_PROVIDER_ERROR",
      retryable: true,
    });
    expect(String(error)).not.toContain("provider secret");
  });

  it("prevents concurrent duplicate joins for the same meeting", async () => {
    let resolve!: (value: ProviderMeetingConnection) => void;
    const deferred = new Promise<ProviderMeetingConnection>((accept) => {
      resolve = accept;
    });
    const adapter = provider({ join: vi.fn(async () => deferred) });
    const service = coordinator(adapter);
    const first = service.join("controlled", request);
    await Promise.resolve();
    await expect(service.join("controlled", request)).rejects.toMatchObject({
      code: "MEETING_ALREADY_CONNECTED",
    });
    resolve(connection());
    await expect(first).resolves.toMatchObject({ status: "active" });
    expect(adapter.join).toHaveBeenCalledOnce();
  });

  it("does not mutate local media state when the provider operation fails", async () => {
    const adapter = provider({
      mute: async (_context: MeetingProviderOperationContext) => {
        throw new Error("provider mute failed");
      },
    });
    const service = coordinator(adapter);
    await service.join("controlled", request);
    await expect(service.mute("meeting-1", "worker-1")).rejects.toMatchObject({
      code: "MEETING_PROVIDER_ERROR",
    });
    expect(service.get("meeting-1", "worker-1").muted).toBe(false);
  });
});
