import type {
  MeetingScreenFrameSession,
  MeetingScreenSource,
  MeetingScreenSourceAuthorizationRequest,
} from "@1122/meeting-protocol";

export type MeetingScreenTargetClassification = "shareable" | "protected";

export interface MeetingScreenTarget {
  readonly workerId: string;
  readonly source: MeetingScreenSource;
  readonly classification: MeetingScreenTargetClassification;
  readonly enabled: boolean;
}

export interface MeetingScreenFrameFactory {
  open(
    request: MeetingScreenSourceAuthorizationRequest,
    signal: AbortSignal,
  ): Promise<MeetingScreenFrameSession>;
}

export interface MeetingScreenTargetBinding {
  readonly target: MeetingScreenTarget;
  readonly factory: MeetingScreenFrameFactory;
}

export interface WorkstationScreenFrameFactoryOptions {
  readonly workstationId: string;
  readonly target: "desktop" | "browser";
  readonly framesPerSecond?: number;
  readonly durationSeconds?: number;
  readonly maxFrameBytes?: number;
}
