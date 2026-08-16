import type { VisemeCue } from "@1122/avatar-protocol";

export const AUDIO_FORMATS = ["mp3", "opus", "wav", "pcm"] as const;
export type AudioFormat = (typeof AUDIO_FORMATS)[number];

export interface VoiceSettings {
  readonly style: string;
  readonly tone: string;
  readonly stability: number;
  readonly speed: number;
  readonly pitch: number;
}

export interface VoiceProfile {
  readonly id: string;
  readonly language: string;
  readonly settings: VoiceSettings;
}

export interface TTSProviderDescriptor {
  readonly id: string;
  readonly supportsStreaming: boolean;
  readonly formats: readonly AudioFormat[];
}

export interface TTSProviderRequest {
  readonly speechId: string;
  readonly text: string;
  readonly voice: VoiceProfile;
  readonly format: AudioFormat;
  readonly signal: AbortSignal;
}

export interface ProviderAudioResult {
  readonly contentType: string;
  readonly format: AudioFormat;
  readonly stream: AsyncIterable<Uint8Array>;
  readonly byteLength?: number;
  readonly durationMs?: number;
  readonly visemes?: readonly VisemeCue[];
}

export interface TTSProvider {
  readonly descriptor: TTSProviderDescriptor;
  synthesize(request: TTSProviderRequest): Promise<ProviderAudioResult>;
}

export interface SpeechSynthesisInput {
  readonly workerId: string;
  readonly text: string;
  readonly voice: VoiceProfile;
  readonly providerId?: string;
  readonly format?: AudioFormat;
}

export type SpeechSynthesisStatus =
  | "queued"
  | "synthesizing"
  | "streaming"
  | "completed"
  | "failed"
  | "cancelled";

export interface AudioResult extends ProviderAudioResult {
  readonly speechId: string;
  readonly workerId: string;
  readonly providerId: string;
  readonly voiceId: string;
  readonly language: string;
}

export interface SpeechSynthesisHandle {
  readonly id: string;
  readonly workerId: string;
  readonly result: Promise<AudioResult>;
  readonly status: SpeechSynthesisStatus;
  cancel(): Promise<boolean>;
}
