import { createDomainEvent, type EventBus } from "@1122/events";
import type {
  MeetingAvatarVideoBridgeOptions,
  MeetingAvatarVideoProfile,
  MeetingAvatarVideoPublication,
  MeetingAvatarVideoPublisher,
  MeetingAvatarVideoSession,
  MeetingAvatarVideoStatus,
  StartMeetingAvatarVideoInput,
} from "./contracts.js";
import { MeetingAvatarVideoError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

export const DEFAULT_MEETING_AVATAR_VIDEO_PROFILES = Object.freeze([
  Object.freeze({ width: 1280, height: 720, framesPerSecond: 30 }),
  Object.freeze({ width: 960, height: 540, framesPerSecond: 24 }),
  Object.freeze({ width: 640, height: 360, framesPerSecond: 15 }),
]);

interface MutableSession extends MeetingAvatarVideoSession {
  profile: MeetingAvatarVideoProfile;
  status: MeetingAvatarVideoStatus;
  lowSamples: number;
  profileIndex: number;
  readonly controller: AbortController;
  readonly publication: MeetingAvatarVideoPublication;
  readonly captureSurface: CaptureSurface;
}

interface CaptureSurface {
  readonly canvas: HTMLCanvasElement;
  resize(profile: MeetingAvatarVideoProfile): void;
  stop(): void;
}

function validateProfile(profile: MeetingAvatarVideoProfile): boolean {
  return (
    Number.isInteger(profile.width) &&
    profile.width >= 320 &&
    profile.width <= 3840 &&
    Number.isInteger(profile.height) &&
    profile.height >= 180 &&
    profile.height <= 2160 &&
    Number.isFinite(profile.framesPerSecond) &&
    profile.framesPerSecond >= 5 &&
    profile.framesPerSecond <= 60
  );
}

export class MeetingAvatarVideoBridge {
  private readonly profiles: readonly MeetingAvatarVideoProfile[];
  private readonly lowFpsSamples: number;
  private readonly lowFpsRatio: number;
  private session?: MutableSession;

  constructor(
    private readonly publisher: MeetingAvatarVideoPublisher,
    private readonly events: EventBus,
    options: MeetingAvatarVideoBridgeOptions = {},
  ) {
    this.profiles = Object.freeze([
      ...(options.profiles ?? DEFAULT_MEETING_AVATAR_VIDEO_PROFILES),
    ]);
    this.lowFpsSamples = options.lowFpsSamples ?? 3;
    this.lowFpsRatio = options.lowFpsRatio ?? 0.75;
    if (
      this.profiles.length === 0 ||
      this.profiles.some((profile) => !validateProfile(profile)) ||
      !Number.isInteger(this.lowFpsSamples) ||
      this.lowFpsSamples < 1 ||
      this.lowFpsSamples > 100 ||
      !Number.isFinite(this.lowFpsRatio) ||
      this.lowFpsRatio <= 0 ||
      this.lowFpsRatio >= 1
    )
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_VALIDATION",
        "Meeting avatar video options are invalid",
      );
  }

  async start(
    input: StartMeetingAvatarVideoInput,
  ): Promise<MeetingAvatarVideoSession> {
    if (this.session)
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_VALIDATION",
        "Meeting avatar video is already active",
      );
    if (
      !UUID.test(input.meetingId) ||
      !UUID.test(input.workerId) ||
      !ID.test(input.avatarId) ||
      !input.canvas ||
      typeof input.canvas.captureStream !== "function"
    )
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_VALIDATION",
        "Meeting avatar video input is invalid",
      );
    const controller = new AbortController();
    const captureSurface = this.createCaptureSurface(
      input.canvas,
      this.profiles[0]!,
    );
    let stream: MediaStream | undefined;
    let track: MediaStreamTrack | undefined;
    let profileIndex = 0;
    for (const [index, profile] of this.profiles.entries()) {
      try {
        captureSurface.resize(profile);
        stream = captureSurface.canvas.captureStream(profile.framesPerSecond);
        track = stream.getVideoTracks()[0];
        if (!track)
          throw new MeetingAvatarVideoError(
            "MEETING_AVATAR_VIDEO_CAPTURE_FAILED",
            "Avatar canvas returned no video track",
          );
        await this.applyProfile(track, profile);
        profileIndex = index;
        break;
      } catch {
        track?.stop();
        stream?.getTracks().forEach((value) => value.stop());
        stream = undefined;
        track = undefined;
      }
    }
    if (!stream || !track) {
      captureSurface.stop();
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_CAPTURE_FAILED",
        "Avatar canvas could not produce a meeting video track",
        true,
      );
    }
    let publication: MeetingAvatarVideoPublication;
    try {
      publication = await this.publisher.publish({
        ...input,
        stream,
        track,
        profile: this.profiles[profileIndex]!,
        signal: controller.signal,
      });
    } catch (error) {
      captureSurface.stop();
      track.stop();
      stream.getTracks().forEach((value) => value.stop());
      throw error instanceof MeetingAvatarVideoError
        ? error
        : new MeetingAvatarVideoError(
            "MEETING_AVATAR_VIDEO_PUBLISH_FAILED",
            "Avatar meeting video publication failed",
            true,
          );
    }
    const session: MutableSession = {
      meetingId: input.meetingId,
      workerId: input.workerId,
      avatarId: input.avatarId,
      stream,
      track,
      profile: this.profiles[profileIndex]!,
      profileIndex,
      status: "active",
      lowSamples: 0,
      controller,
      publication,
      captureSurface,
      reportRenderFps: (fps) => this.reportRenderFps(session, fps),
      stop: () => this.stop(session),
    };
    this.session = session;
    await this.publish("meeting.avatar.video.started", session);
    return session;
  }

  private async reportRenderFps(
    session: MutableSession,
    framesPerSecond: number,
  ): Promise<boolean> {
    if (
      this.session !== session ||
      session.status !== "active" ||
      !Number.isFinite(framesPerSecond) ||
      framesPerSecond < 0 ||
      framesPerSecond > 240
    )
      return false;
    if (framesPerSecond >= session.profile.framesPerSecond * this.lowFpsRatio) {
      session.lowSamples = 0;
      return false;
    }
    session.lowSamples += 1;
    if (
      session.lowSamples < this.lowFpsSamples ||
      session.profileIndex >= this.profiles.length - 1
    )
      return false;
    const previous = session.profile;
    for (
      let index = session.profileIndex + 1;
      index < this.profiles.length;
      index += 1
    ) {
      const profile = this.profiles[index]!;
      try {
        session.captureSurface.resize(profile);
        await this.applyProfile(session.track, profile);
        session.profileIndex = index;
        session.profile = profile;
        session.lowSamples = 0;
        await this.publish("meeting.avatar.video.adapted", session, previous);
        return true;
      } catch {
        session.captureSurface.resize(previous);
        // Continue to the next bounded fallback profile.
      }
    }
    return false;
  }

  private async stop(session: MutableSession): Promise<boolean> {
    if (this.session !== session || session.status !== "active") return false;
    session.status = "stopping";
    session.controller.abort();
    await session.publication.stop();
    session.stream.getTracks().forEach((track) => track.stop());
    session.captureSurface.stop();
    session.status = "stopped";
    this.session = undefined;
    await this.publish("meeting.avatar.video.stopped", session);
    return true;
  }

  private async applyProfile(
    track: MediaStreamTrack,
    profile: MeetingAvatarVideoProfile,
  ): Promise<void> {
    if (typeof track.applyConstraints !== "function") return;
    await track.applyConstraints({
      width: { ideal: profile.width },
      height: { ideal: profile.height },
      frameRate: {
        ideal: profile.framesPerSecond,
        max: profile.framesPerSecond,
      },
    });
  }

  private createCaptureSurface(
    source: HTMLCanvasElement,
    initialProfile: MeetingAvatarVideoProfile,
  ): CaptureSurface {
    const document = source.ownerDocument;
    const view = document?.defaultView;
    if (!document || !view)
      return {
        canvas: source,
        resize: () => undefined,
        stop: () => undefined,
      };

    const output = document.createElement("canvas");
    const context = output.getContext("2d", { alpha: false });
    if (!context)
      throw new MeetingAvatarVideoError(
        "MEETING_AVATAR_VIDEO_UNSUPPORTED",
        "Meeting avatar video rendering is unavailable",
      );
    let stopped = false;
    let frame = 0;
    const resize = (profile: MeetingAvatarVideoProfile) => {
      if (output.width !== profile.width || output.height !== profile.height) {
        output.width = profile.width;
        output.height = profile.height;
      }
    };
    const draw = () => {
      if (stopped) return;
      const width = Math.max(1, source.width);
      const height = Math.max(1, source.height);
      const scale = Math.min(output.width / width, output.height / height);
      const targetWidth = width * scale;
      const targetHeight = height * scale;
      const left = (output.width - targetWidth) / 2;
      const top = (output.height - targetHeight) / 2;
      context.fillStyle = "#10141c";
      context.fillRect(0, 0, output.width, output.height);
      context.drawImage(source, left, top, targetWidth, targetHeight);
      frame = view.requestAnimationFrame(draw);
    };
    resize(initialProfile);
    draw();
    return {
      canvas: output,
      resize,
      stop: () => {
        if (stopped) return;
        stopped = true;
        view.cancelAnimationFrame(frame);
      },
    };
  }

  private publish(
    type:
      | "meeting.avatar.video.started"
      | "meeting.avatar.video.adapted"
      | "meeting.avatar.video.stopped",
    session: MutableSession,
    previous?: MeetingAvatarVideoProfile,
  ): Promise<void> {
    const common = {
      subject: { kind: "meeting" as const, id: session.meetingId },
      correlation: { meetingId: session.meetingId, workerId: session.workerId },
    };
    const identity = {
      meetingId: session.meetingId,
      workerId: session.workerId,
      avatarId: session.avatarId,
      width: session.profile.width,
      height: session.profile.height,
      framesPerSecond: session.profile.framesPerSecond,
    };
    if (type === "meeting.avatar.video.adapted")
      return this.events.publish(
        createDomainEvent({
          type,
          ...common,
          data: {
            ...identity,
            previousWidth: previous?.width ?? session.profile.width,
            previousHeight: previous?.height ?? session.profile.height,
            previousFramesPerSecond:
              previous?.framesPerSecond ?? session.profile.framesPerSecond,
          },
        }),
      );
    return this.events.publish(
      createDomainEvent({ type, ...common, data: identity }),
    );
  }
}
