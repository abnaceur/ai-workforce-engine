import type { AudioFormat, VoiceProfile } from "@1122/speech";
import type {
  StartVoiceTurnInput,
  VoiceTurnHandle,
} from "@1122/voice-conversation";

export type MeetingAudioFrameOrigin = "remote" | "local-loopback";

export interface MeetingAudioFrame {
  readonly meetingId: string;
  readonly participantId: string;
  readonly sequence: number;
  readonly capturedAtMs: number;
  readonly sampleRateHz: number;
  readonly channels: 1 | 2;
  readonly pcm16: Uint8Array;
  readonly origin: MeetingAudioFrameOrigin;
}

export interface ReceiveMeetingAudioRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly signal: AbortSignal;
}

export interface SendMeetingAudioRequest {
  readonly meetingId: string;
  readonly workerId: string;
  readonly turnId: string;
  readonly participantId: string;
  readonly contentType: string;
  readonly format: AudioFormat;
  readonly audio: AsyncIterable<Uint8Array>;
  readonly signal: AbortSignal;
}

export interface MeetingAudioTransport {
  receive(
    request: ReceiveMeetingAudioRequest,
  ): AsyncIterable<MeetingAudioFrame>;
  send(request: SendMeetingAudioRequest): Promise<void>;
}

export interface VoiceActivityDecision {
  readonly speech: boolean;
  readonly rms: number;
}

export interface VoiceActivityDetector {
  analyze(frame: MeetingAudioFrame): VoiceActivityDecision;
}

export interface MeetingVoiceTurnPort {
  start(input: StartVoiceTurnInput): Promise<VoiceTurnHandle>;
}

export interface StartMeetingAudioSessionInput {
  readonly meetingId: string;
  readonly workerId: string;
  readonly workerParticipantId: string;
  readonly conversationId: string;
  readonly voice: VoiceProfile;
  readonly language?: string;
  readonly sttProviderId?: string;
  readonly ttsProviderId?: string;
  readonly audioFormat?: AudioFormat;
  readonly participantOperatorId?: (
    participantId: string,
  ) => string | undefined;
}

export type MeetingAudioSessionStatus =
  | "receiving"
  | "stopping"
  | "stopped"
  | "failed";

export interface MeetingAudioSessionHandle {
  readonly meetingId: string;
  readonly workerId: string;
  readonly done: Promise<void>;
  readonly status: MeetingAudioSessionStatus;
  stop(): Promise<boolean>;
}

export interface MeetingAudioPipelineOptions {
  readonly minSpeechFrames?: number;
  readonly endSilenceFrames?: number;
  readonly maxUtteranceMs?: number;
  readonly maxQueuedUtterances?: number;
  readonly echoGuardMs?: number;
  readonly clock?: () => number;
}
