export const MEETING_PROVIDER_CAPABILITIES = [
  "audio.receive",
  "audio.send",
  "camera.send",
  "screen.share",
  "metadata.read",
] as const;

export type MeetingProviderCapability =
  (typeof MEETING_PROVIDER_CAPABILITIES)[number];

export const MEETING_ACTIONS = [
  "meeting.join",
  "meeting.leave",
  "meeting.mute",
  "meeting.unmute",
  "meeting.camera.start",
  "meeting.camera.stop",
  "meeting.screen.share",
  "meeting.screen.stop",
] as const;

export type MeetingAction = (typeof MEETING_ACTIONS)[number];

export interface MeetingProviderDescriptor {
  readonly id: string;
  readonly name: string;
  readonly capabilities: readonly MeetingProviderCapability[];
}

export interface MeetingJoinRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly meetingUrl: string;
  readonly displayName: string;
  readonly credentialHandle?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface ProviderMeetingConnection {
  readonly id: string;
  readonly externalMeetingId: string;
  readonly participantId: string;
  readonly joinedAt: string;
  readonly metadata: Readonly<Record<string, string>>;
}

export type MeetingScreenSourceKind =
  | "workstation"
  | "browser"
  | "presentation"
  | "application";

export interface MeetingScreenSource {
  readonly kind: MeetingScreenSourceKind;
  readonly sourceId: string;
}

export interface MeetingScreenSourceAuthorizationRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly source: MeetingScreenSource;
}

export interface MeetingScreenSourceAuthorizer {
  authorize(request: MeetingScreenSourceAuthorizationRequest): Promise<boolean>;
}

export const DENY_ALL_MEETING_SCREEN_SOURCES: MeetingScreenSourceAuthorizer =
  Object.freeze({ authorize: async () => false });

export interface MeetingScreenFrame {
  readonly mediaType: "image/png" | "image/jpeg";
  readonly width: number;
  readonly height: number;
  readonly contentBase64: string;
  readonly capturedAt: string;
}

export interface MeetingScreenFrameSession {
  read(signal: AbortSignal): Promise<MeetingScreenFrame>;
  close(): Promise<void>;
}

export interface MeetingScreenFrameProvider {
  open(
    request: MeetingScreenSourceAuthorizationRequest,
    signal: AbortSignal,
  ): Promise<MeetingScreenFrameSession>;
}

export interface MeetingProviderOperationContext {
  readonly meetingId: string;
  readonly workerId: string;
  readonly connection: ProviderMeetingConnection;
  readonly signal: AbortSignal;
}

export interface MeetingProvider {
  readonly descriptor: MeetingProviderDescriptor;
  join(
    request: MeetingJoinRequest,
    signal: AbortSignal,
  ): Promise<ProviderMeetingConnection>;
  leave(context: MeetingProviderOperationContext): Promise<void>;
  mute(context: MeetingProviderOperationContext): Promise<void>;
  unmute(context: MeetingProviderOperationContext): Promise<void>;
  startCamera(context: MeetingProviderOperationContext): Promise<void>;
  stopCamera(context: MeetingProviderOperationContext): Promise<void>;
  shareScreen(
    context: MeetingProviderOperationContext,
    source: MeetingScreenSource,
  ): Promise<void>;
  stopScreenShare(context: MeetingProviderOperationContext): Promise<void>;
}

export interface MeetingAuthorizationRequest {
  readonly workerId: string;
  readonly meetingId: string;
  readonly action: MeetingAction;
}

export interface MeetingAuthorizer {
  authorize(request: MeetingAuthorizationRequest): Promise<boolean>;
}

export const DENY_ALL_MEETING_AUTHORIZER: MeetingAuthorizer = Object.freeze({
  authorize: async () => false,
});

export type MeetingConnectionStatus =
  | "joining"
  | "active"
  | "leaving"
  | "left"
  | "failed";

export interface MeetingConnection {
  readonly meetingId: string;
  readonly workerId: string;
  readonly providerId: string;
  readonly status: MeetingConnectionStatus;
  readonly muted: boolean;
  readonly cameraActive: boolean;
  readonly screenSource?: MeetingScreenSource;
  readonly externalMeetingId?: string;
  readonly participantId?: string;
  readonly joinedAt?: string;
  readonly leftAt?: string;
}
