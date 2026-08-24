import type {
  MeetingScreenFrameProvider,
  MeetingScreenSource,
} from "@1122/meeting-protocol";

export interface JitsiParticipant {
  readonly id: string;
  readonly displayName: string;
  readonly role?: string;
}

export interface JitsiMeetingMetadata {
  readonly roomName: string;
  readonly participantId: string;
  readonly participants: readonly JitsiParticipant[];
  readonly audioMuted: boolean;
  readonly videoMuted: boolean;
  readonly audioAvailable: boolean;
  readonly videoAvailable: boolean;
  readonly screenSharing: boolean;
}

export interface JitsiRuntimeJoinRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly meetingUrl: string;
  readonly roomName: string;
  readonly displayName: string;
  readonly jwt?: string;
}

export interface JitsiRuntimeConnection {
  readonly participantId: string;
  setAudioMuted(muted: boolean, signal: AbortSignal): Promise<void>;
  setVideoMuted(muted: boolean, signal: AbortSignal): Promise<void>;
  setScreenSharing(
    active: boolean,
    source: MeetingScreenSource | undefined,
    signal: AbortSignal,
  ): Promise<void>;
  getMetadata(signal: AbortSignal): Promise<JitsiMeetingMetadata>;
  leave(signal: AbortSignal): Promise<void>;
}

export interface JitsiBrowserRuntime {
  connect(
    request: JitsiRuntimeJoinRequest,
    signal: AbortSignal,
  ): Promise<JitsiRuntimeConnection>;
}

export interface JitsiCredentialResolver {
  resolve(credentialHandle: string, signal: AbortSignal): Promise<string>;
}

export interface JitsiAdapterOptions {
  readonly runtime: JitsiBrowserRuntime;
  readonly allowedOrigins: readonly string[];
  readonly credentialResolver?: JitsiCredentialResolver;
  readonly allowedScreenSources?: readonly MeetingScreenSource["kind"][];
}

export interface PlaywrightJitsiRuntimeOptions {
  readonly headless?: boolean;
  readonly launchArgs?: readonly string[];
  readonly joinTimeoutMs?: number;
  readonly ignoreHTTPSErrors?: boolean;
  readonly screenCaptureAllowed?: boolean;
  readonly screenFrameProvider?: MeetingScreenFrameProvider;
}
