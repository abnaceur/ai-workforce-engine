export interface MeetingAvatarVideoProfile {
  readonly width: number;
  readonly height: number;
  readonly framesPerSecond: number;
}

export interface PublishMeetingAvatarVideoRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly avatarId: string;
  readonly track: MediaStreamTrack;
  readonly stream: MediaStream;
  readonly profile: MeetingAvatarVideoProfile;
  readonly signal: AbortSignal;
}

export interface MeetingAvatarVideoPublication {
  stop(): Promise<void>;
}

export interface MeetingAvatarVideoPublisher {
  publish(
    request: PublishMeetingAvatarVideoRequest,
  ): Promise<MeetingAvatarVideoPublication>;
}

export interface StartMeetingAvatarVideoInput {
  readonly meetingId: string;
  readonly workerId: string;
  readonly avatarId: string;
  readonly canvas: HTMLCanvasElement;
}

export type MeetingAvatarVideoStatus = "active" | "stopping" | "stopped";

export interface MeetingAvatarVideoSession {
  readonly meetingId: string;
  readonly workerId: string;
  readonly avatarId: string;
  readonly stream: MediaStream;
  readonly track: MediaStreamTrack;
  readonly profile: MeetingAvatarVideoProfile;
  readonly status: MeetingAvatarVideoStatus;
  reportRenderFps(framesPerSecond: number): Promise<boolean>;
  stop(): Promise<boolean>;
}

export interface MeetingAvatarVideoBridgeOptions {
  readonly profiles?: readonly MeetingAvatarVideoProfile[];
  readonly lowFpsSamples?: number;
  readonly lowFpsRatio?: number;
}
