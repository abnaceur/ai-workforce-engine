import {
  AUDIO_FORMATS,
  type AudioFormat,
  type SpeechSynthesisInput,
  type VoiceProfile,
} from "./contracts.js";
import { SpeechError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ID = /^[a-z0-9][a-z0-9._-]*$/i;
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;

export function normalizeVoiceProfile(
  input: VoiceProfile | unknown,
): VoiceProfile {
  if (!input || typeof input !== "object")
    throw new SpeechError("TTS_VALIDATION", "Voice profile is invalid");
  const candidate = input as Partial<VoiceProfile>;
  const id = candidate.id?.trim();
  const language = candidate.language?.trim();
  const style = candidate.settings?.style?.trim();
  const tone = candidate.settings?.tone?.trim();
  if (!id || !ID.test(id) || id.length > 100)
    throw new SpeechError("TTS_VALIDATION", "Voice id is invalid");
  if (!language || !LANGUAGE.test(language) || language.length > 16)
    throw new SpeechError("TTS_VALIDATION", "Voice language is invalid");
  if (!style || style.length > 100 || !tone || tone.length > 100)
    throw new SpeechError("TTS_VALIDATION", "Voice style or tone is invalid");
  const { stability, speed, pitch } = candidate.settings ?? {};
  if (
    typeof stability !== "number" ||
    !Number.isFinite(stability) ||
    stability < 0 ||
    stability > 1 ||
    typeof speed !== "number" ||
    !Number.isFinite(speed) ||
    speed < 0.5 ||
    speed > 2 ||
    typeof pitch !== "number" ||
    !Number.isFinite(pitch) ||
    pitch < -1 ||
    pitch > 1
  )
    throw new SpeechError(
      "TTS_VALIDATION",
      "Voice numeric settings are invalid",
    );
  return Object.freeze({
    id,
    language,
    settings: Object.freeze({ style, tone, stability, speed, pitch }),
  });
}

export function normalizeSynthesisInput(
  input: SpeechSynthesisInput,
): Required<Omit<SpeechSynthesisInput, "providerId" | "format">> &
  Pick<SpeechSynthesisInput, "providerId"> & { readonly format: AudioFormat } {
  if (!UUID.test(input.workerId))
    throw new SpeechError("TTS_VALIDATION", "Worker id must be a UUID");
  const text = input.text?.trim();
  if (!text || text.length > 20_000 || Buffer.byteLength(text) > 64_000)
    throw new SpeechError("TTS_VALIDATION", "Speech text is invalid");
  const providerId = input.providerId?.trim();
  if (
    providerId !== undefined &&
    (!ID.test(providerId) || providerId.length > 100)
  )
    throw new SpeechError("TTS_VALIDATION", "Speech provider id is invalid");
  const format = input.format ?? "mp3";
  if (!AUDIO_FORMATS.includes(format))
    throw new SpeechError("TTS_VALIDATION", "Audio format is invalid");
  return Object.freeze({
    workerId: input.workerId,
    text,
    voice: normalizeVoiceProfile(input.voice),
    ...(providerId ? { providerId } : {}),
    format,
  });
}
