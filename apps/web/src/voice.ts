export interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

export interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: BrowserSpeechRecognitionAlternative;
}

export interface BrowserSpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: ArrayLike<BrowserSpeechRecognitionResult>;
}

export interface BrowserSpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionAvailability =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

export interface BrowserSpeechRecognitionOptions {
  readonly langs: readonly string[];
  readonly processLocally: boolean;
}

export interface BrowserSpeechRecognitionConstructor {
  new (): BrowserSpeechRecognition;
  available?(
    options: BrowserSpeechRecognitionOptions,
  ): Promise<SpeechRecognitionAvailability>;
  install?(options: BrowserSpeechRecognitionOptions): Promise<boolean>;
}

declare global {
  interface Window {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  }
}

export function recognitionConstructor():
  | BrowserSpeechRecognitionConstructor
  | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

const ON_DEVICE_LANGUAGES = Object.freeze({
  de: "de-DE",
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  hi: "hi-IN",
  id: "id-ID",
  it: "it-IT",
  ja: "ja-JP",
  ko: "ko-KR",
  pl: "pl-PL",
  pt: "pt-BR",
  ru: "ru-RU",
  th: "th-TH",
  tr: "tr-TR",
  vi: "vi-VN",
  zh: "zh-CN",
} as const);

function onDeviceLanguage(language: string): string | undefined {
  const base = language.trim().toLowerCase().split("-", 1)[0];
  if (!base) return undefined;
  return ON_DEVICE_LANGUAGES[base as keyof typeof ON_DEVICE_LANGUAGES];
}

export async function prepareOnDeviceRecognition(
  Recognition: BrowserSpeechRecognitionConstructor,
  language: string,
  timeoutMs = 2_000,
): Promise<string | undefined> {
  const localLanguage = onDeviceLanguage(language);
  if (!localLanguage || !Recognition.available || !Recognition.install)
    return undefined;
  const options = Object.freeze({
    langs: Object.freeze([localLanguage]),
    processLocally: true,
  });
  try {
    const availability = await boundedRecognitionPromise(
      Recognition.available(options),
      timeoutMs,
    );
    if (availability === "available") return localLanguage;
    if (
      (availability === "downloadable" ||
        availability === "downloading") &&
      (await boundedRecognitionPromise(Recognition.install(options), timeoutMs))
    )
      return localLanguage;
  } catch {
    // Experimental browser implementations can reject capability checks.
  }
  return undefined;
}

async function boundedRecognitionPromise<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T | undefined> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    return undefined;
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export function speechChunks(text: string, maximum = 220): readonly string[] {
  const normalized = text.replace(/\s+/gu, " ").trim();
  if (!normalized) return [];
  if (!Number.isSafeInteger(maximum) || maximum < 80 || maximum > 500)
    throw new Error("Speech chunk size is invalid");
  const sentences = normalized.match(/[^.!?]+(?:[.!?]+|$)/gu) ?? [normalized];
  const chunks: string[] = [];
  for (const sentence of sentences) {
    let remaining = sentence.trim();
    while (remaining.length > maximum) {
      const window = remaining.slice(0, maximum + 1);
      const boundary = Math.max(
        window.lastIndexOf(", "),
        window.lastIndexOf("; "),
        window.lastIndexOf(": "),
        window.lastIndexOf(" "),
      );
      const cut =
        boundary >= Math.floor(maximum * 0.55) ? boundary + 1 : maximum;
      chunks.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) chunks.push(remaining);
  }
  return Object.freeze(chunks);
}

function voiceScore(voice: SpeechSynthesisVoice, language: string): number {
  const name = voice.name.toLowerCase();
  const locale = voice.lang.toLowerCase();
  const requested = language.toLowerCase().split("-", 1)[0] ?? "en";
  let score = locale.startsWith(requested) ? 80 : 0;
  if (/natural|neural|premium|enhanced|online/iu.test(name)) score += 120;
  if (/google|microsoft|apple/iu.test(name)) score += 35;
  if (
    /andrew|arthur|brian|christopher|daniel|davis|george|guy|ryan|alex/iu.test(
      name,
    )
  )
    score += 35;
  if (/male/iu.test(name)) score += 20;
  if (voice.localService) score += 12;
  if (voice.default) score += 8;
  return score;
}

export function preferredSpeechVoice(
  voices: readonly SpeechSynthesisVoice[],
  language = "en-GB",
): SpeechSynthesisVoice | undefined {
  return [...voices]
    .filter(({ lang }) =>
      lang.toLowerCase().startsWith(language.slice(0, 2).toLowerCase()),
    )
    .sort(
      (left, right) => voiceScore(right, language) - voiceScore(left, language),
    )[0];
}

export function recognitionErrorMessage(code: string): string {
  if (code === "not-allowed" || code === "service-not-allowed")
    return "Microphone access is blocked. Allow microphone access or type your message below.";
  if (code === "audio-capture")
    return "No working microphone was found. Check your audio input or type your message below.";
  if (code === "network")
    return "This browser's speech service is unavailable. Tap to retry with on-device recognition or type your message below.";
  if (code === "language-not-supported")
    return "On-device recognition is not available for this language. Choose a supported browser language or type your message below.";
  if (code === "no-speech")
    return "I did not hear any speech. Tap the microphone and try again.";
  return "Voice recognition stopped unexpectedly. You can try again or type your message.";
}
