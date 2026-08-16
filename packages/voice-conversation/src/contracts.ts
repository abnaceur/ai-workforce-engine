import type { AgentContextSection } from "@1122/agent-runtime";
import type {
  AudioFormat,
  AudioResult,
  AudioSourceMetadata,
  SpeechRecognitionHandle,
  SpeechRecognitionInput,
  SpeechSynthesisHandle,
  SpeechSynthesisInput,
  TranscriptResult,
  VoiceProfile,
} from "@1122/speech";

export type VoiceTurnStatus =
  | "listening"
  | "thinking"
  | "speaking"
  | "completed"
  | "interrupted"
  | "failed";

export interface StartVoiceTurnInput {
  readonly workerId: string;
  readonly conversationId: string;
  readonly operatorId: string;
  readonly audio: AsyncIterable<Uint8Array>;
  readonly mediaType: string;
  readonly byteLength?: number;
  readonly language?: string;
  readonly source: AudioSourceMetadata;
  readonly sttProviderId?: string;
  readonly ttsProviderId?: string;
  readonly voice: VoiceProfile;
  readonly audioFormat?: AudioFormat;
}

export interface VoiceReasoningRequest {
  readonly turnId: string;
  readonly workerId: string;
  readonly conversationId: string;
  readonly transcript: TranscriptResult;
  readonly signal: AbortSignal;
}

export interface VoiceReasoningResult {
  readonly text: string;
  readonly runId: string;
}

export interface VoiceReasoningPort {
  respond(request: VoiceReasoningRequest): Promise<VoiceReasoningResult>;
}

export interface VoiceConversationStore {
  recordUserTranscript(input: {
    readonly workerId: string;
    readonly conversationId: string;
    readonly operatorId: string;
    readonly content: string;
    readonly transcriptionId: string;
  }): Promise<{ readonly messageId: string }>;
  recordWorkerResponse(input: {
    readonly workerId: string;
    readonly conversationId: string;
    readonly content: string;
    readonly runId: string;
  }): Promise<{ readonly messageId: string }>;
}

export interface VoiceRecognizer {
  transcribe(input: SpeechRecognitionInput): SpeechRecognitionHandle;
}

export interface VoiceSynthesizer {
  synthesize(input: SpeechSynthesisInput): SpeechSynthesisHandle;
}

export type VoiceLatencyMetric =
  | "stt"
  | "reasoning"
  | "tts_first_audio"
  | "turn_first_audio"
  | "turn_total";

export interface VoiceLatencyMeasurement {
  readonly turnId: string;
  readonly workerId: string;
  readonly conversationId: string;
  readonly metric: VoiceLatencyMetric;
  readonly valueMs: number;
}

export interface VoiceLatencySink {
  record(measurement: VoiceLatencyMeasurement): void | Promise<void>;
}

export interface VoiceTurnResult {
  readonly turnId: string;
  readonly workerId: string;
  readonly conversationId: string;
  readonly transcript: TranscriptResult;
  readonly response: VoiceReasoningResult;
  readonly audio: AudioResult;
}

export interface VoiceTurnHandle {
  readonly id: string;
  readonly workerId: string;
  readonly conversationId: string;
  readonly result: Promise<VoiceTurnResult>;
  readonly status: VoiceTurnStatus;
  interrupt(): Promise<boolean>;
}

export interface VoiceAgentContext {
  readonly runtimeProfileId: string;
  readonly context: readonly AgentContextSection[];
}

export interface VoiceAgentContextPort {
  build(request: VoiceReasoningRequest): Promise<VoiceAgentContext>;
}
