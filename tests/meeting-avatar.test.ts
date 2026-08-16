import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  MeetingAvatarVideoBridge,
  MeetingAvatarVideoError,
  RtpSenderMeetingAvatarVideoPublisher,
  type MeetingAvatarVideoProfile,
  type MeetingAvatarVideoPublisher,
  type PublishMeetingAvatarVideoRequest,
} from "@1122/meeting-avatar";
import { describe, expect, it, vi } from "vitest";

class FakeTrack {
  readonly kind = "video";
  readyState: MediaStreamTrackState = "live";
  readonly constraints: MediaTrackConstraints[] = [];
  stop = vi.fn(() => {
    this.readyState = "ended";
  });
  applyConstraints = vi.fn(async (value: MediaTrackConstraints) => {
    this.constraints.push(value);
  });
}

class FakeStream {
  constructor(readonly track: FakeTrack) {}
  getVideoTracks(): MediaStreamTrack[] {
    return [this.track as unknown as MediaStreamTrack];
  }
  getTracks(): MediaStreamTrack[] {
    return this.getVideoTracks();
  }
}

function canvas(factory: (fps: number) => FakeStream) {
  return {
    captureStream: vi.fn((fps: number) => factory(fps)),
  } as unknown as HTMLCanvasElement;
}

function input(videoCanvas: HTMLCanvasElement) {
  return {
    meetingId: randomUUID(),
    workerId: randomUUID(),
    avatarId: "mounir-production-v1",
    canvas: videoCanvas,
  };
}

function publisherFixture() {
  const requests: PublishMeetingAvatarVideoRequest[] = [];
  const stop = vi.fn(async () => undefined);
  const publisher: MeetingAvatarVideoPublisher = {
    publish: vi.fn(async (request) => {
      requests.push(request);
      return { stop };
    }),
  };
  return { publisher, requests, stop };
}

describe("meeting avatar video bridge", () => {
  it("captures the avatar canvas at 720p/30 FPS and publishes a live track", async () => {
    const track = new FakeTrack();
    const videoCanvas = canvas(() => new FakeStream(track));
    const fixture = publisherFixture();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const bridge = new MeetingAvatarVideoBridge(fixture.publisher, bus);
    const session = await bridge.start(input(videoCanvas));
    expect(videoCanvas.captureStream).toHaveBeenCalledWith(30);
    expect(session.profile).toEqual({
      width: 1280,
      height: 720,
      framesPerSecond: 30,
    });
    expect(fixture.requests[0]).toMatchObject({
      track,
      profile: session.profile,
    });
    expect(track.constraints[0]).toEqual({
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 30 },
    });
    expect(events[0]).toMatchObject({
      type: "meeting.avatar.video.started",
      data: { width: 1280, height: 720, framesPerSecond: 30 },
    });
    await expect(session.stop()).resolves.toBe(true);
    await expect(session.stop()).resolves.toBe(false);
    expect(fixture.stop).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalled();
    expect(session.status).toBe("stopped");
  });

  it("adapts after sustained low render FPS", async () => {
    const track = new FakeTrack();
    const fixture = publisherFixture();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const bridge = new MeetingAvatarVideoBridge(fixture.publisher, bus, {
      lowFpsSamples: 3,
      lowFpsRatio: 0.8,
    });
    const session = await bridge.start(
      input(canvas(() => new FakeStream(track))),
    );
    await expect(session.reportRenderFps(20)).resolves.toBe(false);
    await expect(session.reportRenderFps(20)).resolves.toBe(false);
    await expect(session.reportRenderFps(20)).resolves.toBe(true);
    expect(session.profile).toEqual({
      width: 960,
      height: 540,
      framesPerSecond: 24,
    });
    expect(events.at(-1)).toMatchObject({
      type: "meeting.avatar.video.adapted",
      data: {
        previousWidth: 1280,
        previousHeight: 720,
        previousFramesPerSecond: 30,
        width: 960,
        height: 540,
        framesPerSecond: 24,
      },
    });
  });

  it("falls back when a capture profile cannot be constrained", async () => {
    const first = new FakeTrack();
    first.applyConstraints.mockRejectedValueOnce(new Error("unsupported"));
    const second = new FakeTrack();
    const tracks = [first, second];
    const videoCanvas = canvas(() => new FakeStream(tracks.shift()!));
    const fixture = publisherFixture();
    const bridge = new MeetingAvatarVideoBridge(
      fixture.publisher,
      new InMemoryEventBus(),
    );
    const session = await bridge.start(input(videoCanvas));
    expect(session.profile).toEqual({
      width: 960,
      height: 540,
      framesPerSecond: 24,
    });
    expect(first.stop).toHaveBeenCalled();
    expect(videoCanvas.captureStream).toHaveBeenNthCalledWith(1, 30);
    expect(videoCanvas.captureStream).toHaveBeenNthCalledWith(2, 24);
  });

  it("cleans up capture tracks when publication fails and validates inputs", async () => {
    const track = new FakeTrack();
    const bridge = new MeetingAvatarVideoBridge(
      {
        publish: async () => {
          throw new Error("provider details");
        },
      },
      new InMemoryEventBus(),
    );
    await expect(
      bridge.start(input(canvas(() => new FakeStream(track)))),
    ).rejects.toMatchObject({ code: "MEETING_AVATAR_VIDEO_PUBLISH_FAILED" });
    expect(track.stop).toHaveBeenCalled();
    expect(
      () =>
        new MeetingAvatarVideoBridge(
          { publish: async () => ({ stop: async () => undefined }) },
          new InMemoryEventBus(),
          { profiles: [] },
        ),
    ).toThrowError(
      expect.objectContaining({ code: "MEETING_AVATAR_VIDEO_VALIDATION" }),
    );
  });
});

describe("RTP sender avatar publisher", () => {
  it("replaces and removes the meeting camera track", async () => {
    const replaceTrack = vi.fn(async () => undefined);
    const publisher = new RtpSenderMeetingAvatarVideoPublisher({
      replaceTrack,
    } as unknown as RTCRtpSender);
    const track = new FakeTrack();
    const stream = new FakeStream(track);
    const profile: MeetingAvatarVideoProfile = {
      width: 1280,
      height: 720,
      framesPerSecond: 30,
    };
    const publication = await publisher.publish({
      ...input(canvas(() => stream)),
      track: track as unknown as MediaStreamTrack,
      stream: stream as unknown as MediaStream,
      profile,
      signal: new AbortController().signal,
    });
    expect(replaceTrack).toHaveBeenNthCalledWith(1, track);
    await publication.stop();
    expect(replaceTrack).toHaveBeenNthCalledWith(2, null);
  });

  it("redacts sender failures", async () => {
    const publisher = new RtpSenderMeetingAvatarVideoPublisher({
      replaceTrack: async () => {
        throw new Error("secret peer details");
      },
    } as unknown as RTCRtpSender);
    const track = new FakeTrack();
    const error = await publisher
      .publish({
        ...input(canvas(() => new FakeStream(track))),
        track: track as unknown as MediaStreamTrack,
        stream: new FakeStream(track) as unknown as MediaStream,
        profile: { width: 1280, height: 720, framesPerSecond: 30 },
        signal: new AbortController().signal,
      })
      .catch((value: unknown) => value);
    expect(error).toBeInstanceOf(MeetingAvatarVideoError);
    expect(String(error)).not.toContain("secret");
  });
});
