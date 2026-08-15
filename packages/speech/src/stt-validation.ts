import type {
  AudioSourceMetadata,
  ProviderTranscriptResult,
  SpeechRecognitionInput,
  TranscriptResult,
  TranscriptionSegment,
} from "./stt-contracts.js";
import { SpeechError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/i;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const MEDIA_TYPE = /^audio\/[a-z0-9][a-z0-9.+-]*$/i;

function boundedId(value: unknown, label: string): string {
  if (typeof value !== "string")
    throw new SpeechError("STT_VALIDATION", `${label} is invalid`);
  const normalized = value.trim();
  if (!ID.test(normalized) || normalized.length > 200)
    throw new SpeechError("STT_VALIDATION", `${label} is invalid`);
  return normalized;
}

export function normalizeAudioSource(
  input: AudioSourceMetadata,
): AudioSourceMetadata {
  if (
    !input ||
    typeof input !== "object" ||
    !["microphone", "meeting", "upload"].includes(input.kind)
  )
    throw new SpeechError("STT_VALIDATION", "Audio source is invalid");
  const id = boundedId(input.id, "Audio source id");
  if ((input.kind === "meeting" || input.kind === "upload") && !UUID.test(id))
    throw new SpeechError(
      "STT_VALIDATION",
      `${input.kind} source id must be a UUID`,
    );
  const speakerId =
    input.speakerId === undefined
      ? undefined
      : boundedId(input.speakerId, "Audio speaker id");
  return Object.freeze({
    kind: input.kind,
    id,
    ...(speakerId ? { speakerId } : {}),
  });
}

export interface NormalizedRecognitionInput {
  readonly workerId: string;
  readonly audio: AsyncIterable<Uint8Array>;
  readonly mediaType: string;
  readonly byteLength?: number;
  readonly language?: string;
  readonly source: AudioSourceMetadata;
  readonly timestamps: boolean;
  readonly speakerLabels: boolean;
  readonly providerId?: string;
}

export function normalizeRecognitionInput(
  input: SpeechRecognitionInput,
  maxAudioBytes: number,
): NormalizedRecognitionInput {
  if (!UUID.test(input.workerId))
    throw new SpeechError("STT_VALIDATION", "Worker id must be a UUID");
  if (!input.audio || typeof input.audio[Symbol.asyncIterator] !== "function")
    throw new SpeechError("STT_VALIDATION", "Audio stream is invalid");
  const mediaType = input.mediaType?.trim().toLowerCase();
  if (!MEDIA_TYPE.test(mediaType) || mediaType.length > 100)
    throw new SpeechError("STT_VALIDATION", "Audio media type is invalid");
  if (
    input.byteLength !== undefined &&
    (!Number.isSafeInteger(input.byteLength) ||
      input.byteLength < 1 ||
      input.byteLength > maxAudioBytes)
  )
    throw new SpeechError(
      "STT_AUDIO_LIMIT",
      "Audio exceeds the configured transcription limit",
    );
  const language = input.language?.trim();
  if (
    language !== undefined &&
    (!LANGUAGE.test(language) || language.length > 16)
  )
    throw new SpeechError(
      "STT_VALIDATION",
      "Transcription language is invalid",
    );
  const providerId = input.providerId?.trim();
  if (
    providerId !== undefined &&
    (!PROVIDER_ID.test(providerId) || providerId.length > 100)
  )
    throw new SpeechError("STT_VALIDATION", "STT provider id is invalid");
  return Object.freeze({
    workerId: input.workerId,
    audio: input.audio,
    mediaType,
    ...(input.byteLength === undefined ? {} : { byteLength: input.byteLength }),
    ...(language ? { language } : {}),
    source: normalizeAudioSource(input.source),
    timestamps: input.timestamps ?? true,
    speakerLabels: input.speakerLabels ?? input.source.kind === "meeting",
    ...(providerId ? { providerId } : {}),
  });
}

function confidence(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  )
    throw new SpeechError("STT_PROVIDER_RESPONSE", `${label} is invalid`);
  return value;
}

export function normalizeTranscriptResult(
  input: ProviderTranscriptResult,
  identity: {
    transcriptionId: string;
    workerId: string;
    providerId: string;
    source: AudioSourceMetadata;
  },
): TranscriptResult {
  if (!input || typeof input !== "object")
    throw new SpeechError(
      "STT_PROVIDER_RESPONSE",
      "Transcription result is invalid",
    );
  const text = input.text?.trim();
  if (!text || text.length > 1_000_000 || Buffer.byteLength(text) > 4_000_000)
    throw new SpeechError(
      "STT_PROVIDER_RESPONSE",
      "Transcript text is invalid",
    );
  const language = input.language?.trim();
  if (
    language !== undefined &&
    (!LANGUAGE.test(language) || language.length > 16)
  )
    throw new SpeechError(
      "STT_PROVIDER_RESPONSE",
      "Transcript language is invalid",
    );
  const overallConfidence = confidence(
    input.confidence,
    "Transcript confidence",
  );
  if (
    input.durationMs !== undefined &&
    (!Number.isFinite(input.durationMs) ||
      input.durationMs < 0 ||
      input.durationMs > 86_400_000)
  )
    throw new SpeechError(
      "STT_PROVIDER_RESPONSE",
      "Transcript duration is invalid",
    );
  const rawSegments = input.segments ?? [];
  if (!Array.isArray(rawSegments) || rawSegments.length > 10_000)
    throw new SpeechError(
      "STT_PROVIDER_RESPONSE",
      "Transcript segments are invalid",
    );
  let previousStart = -1;
  const segments: TranscriptionSegment[] = rawSegments.map((segment, index) => {
    const segmentText = segment.text?.trim();
    if (
      !segmentText ||
      segmentText.length > 20_000 ||
      !Number.isFinite(segment.startMs) ||
      !Number.isFinite(segment.endMs) ||
      segment.startMs < 0 ||
      segment.endMs < segment.startMs ||
      segment.startMs < previousStart
    )
      throw new SpeechError(
        "STT_PROVIDER_RESPONSE",
        "Transcript segment is invalid",
      );
    previousStart = segment.startMs;
    const speakerId =
      segment.speakerId === undefined
        ? undefined
        : boundedId(segment.speakerId, "Transcript speaker id");
    const speakerLabel = segment.speakerLabel?.trim();
    if (
      speakerLabel !== undefined &&
      (!speakerLabel || speakerLabel.length > 200)
    )
      throw new SpeechError(
        "STT_PROVIDER_RESPONSE",
        "Transcript speaker label is invalid",
      );
    const segmentConfidence = confidence(
      segment.confidence,
      "Transcript segment confidence",
    );
    return Object.freeze({
      index,
      text: segmentText,
      startMs: segment.startMs,
      endMs: segment.endMs,
      ...(segmentConfidence === undefined
        ? {}
        : { confidence: segmentConfidence }),
      ...(speakerId ? { speakerId } : {}),
      ...(speakerLabel ? { speakerLabel } : {}),
    });
  });
  return Object.freeze({
    transcriptionId: identity.transcriptionId,
    workerId: identity.workerId,
    providerId: identity.providerId,
    source: identity.source,
    text,
    ...(language ? { language } : {}),
    ...(overallConfidence === undefined
      ? {}
      : { confidence: overallConfidence }),
    ...(input.durationMs === undefined ? {} : { durationMs: input.durationMs }),
    segments: Object.freeze(segments),
  });
}
