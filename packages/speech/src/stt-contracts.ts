export const AUDIO_SOURCE_KINDS = ["microphone", "meeting", "upload"] as const;
export type AudioSourceKind = (typeof AUDIO_SOURCE_KINDS)[number];

export interface AudioSourceMetadata {
  readonly kind: AudioSourceKind;
  readonly id: string;
  readonly speakerId?: string;
}

export interface TranscriptionSegment {
  readonly index: number;
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly confidence?: number;
  readonly speakerId?: string;
  readonly speakerLabel?: string;
}

export interface ProviderTranscriptResult {
  readonly text: string;
  readonly language?: string;
  readonly confidence?: number;
  readonly durationMs?: number;
  readonly segments?: readonly Omit<TranscriptionSegment, "index">[];
}

export interface TranscriptResult extends ProviderTranscriptResult {
  readonly transcriptionId: string;
  readonly workerId: string;
  readonly providerId: string;
  readonly source: AudioSourceMetadata;
  readonly segments: readonly TranscriptionSegment[];
}

export interface STTProviderDescriptor {
  readonly id: string;
  readonly supportsStreaming: boolean;
  readonly supportsTimestamps: boolean;
  readonly supportsSpeakerLabels: boolean;
  readonly mediaTypes: readonly string[];
}

export interface STTProviderRequest {
  readonly transcriptionId: string;
  readonly audio: AsyncIterable<Uint8Array>;
  readonly mediaType: string;
  readonly byteLength?: number;
  readonly language?: string;
  readonly source: AudioSourceMetadata;
  readonly timestamps: boolean;
  readonly speakerLabels: boolean;
  readonly signal: AbortSignal;
}

export interface STTProvider {
  readonly descriptor: STTProviderDescriptor;
  transcribe(request: STTProviderRequest): Promise<ProviderTranscriptResult>;
}

export interface SpeechRecognitionInput {
  readonly workerId: string;
  readonly audio: AsyncIterable<Uint8Array>;
  readonly mediaType: string;
  readonly byteLength?: number;
  readonly language?: string;
  readonly source: AudioSourceMetadata;
  readonly timestamps?: boolean;
  readonly speakerLabels?: boolean;
  readonly providerId?: string;
}

export type SpeechRecognitionStatus =
  | "queued"
  | "transcribing"
  | "completed"
  | "failed"
  | "cancelled";

export interface SpeechRecognitionHandle {
  readonly id: string;
  readonly workerId: string;
  readonly result: Promise<TranscriptResult>;
  readonly status: SpeechRecognitionStatus;
  cancel(): Promise<boolean>;
}
