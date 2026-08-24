export interface VoiceAgentConfiguration {
  readonly agentName: string;
  readonly forceAvailable: boolean;
  readonly loadThreshold: number;
  readonly workforceApiOrigin: string;
  readonly sttBaseUrl: string;
  readonly sttApiKey: string;
  readonly ttsBaseUrl: string;
  readonly ttsApiKey: string;
  readonly voiceId: string;
  readonly language: string;
}

function httpUrl(key: string, value: string | undefined): URL {
  if (!value) throw new Error(`${key} is required by the realtime voice agent`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} must be an absolute HTTP(S) URL`);
  }
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error(`${key} must be an absolute HTTP(S) URL`);
  return url;
}

function providerBaseUrl(key: string, value: string | undefined): string {
  const url = httpUrl(key, value);
  url.pathname = url.pathname.replace(
    /\/audio\/(?:transcriptions|speech)\/?$/u,
    "",
  );
  return url.toString().replace(/\/$/u, "");
}

export function loadVoiceAgentConfiguration(
  source: Readonly<Record<string, string | undefined>> = process.env,
): VoiceAgentConfiguration {
  const workforceApiOrigin = httpUrl(
    "WORKFORCE_API_ORIGIN",
    source.WORKFORCE_API_ORIGIN,
  );
  const language = source.VOICE_LANGUAGE?.trim() || "en";
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/iu.test(language))
    throw new Error("VOICE_LANGUAGE is invalid");
  return Object.freeze({
    agentName: source.LIVEKIT_AGENT_NAME?.trim() || "workforce-voice",
    forceAvailable: source.NODE_ENV !== "production",
    loadThreshold: source.NODE_ENV === "production" ? 0.7 : 1,
    workforceApiOrigin: workforceApiOrigin.toString().replace(/\/$/u, ""),
    sttBaseUrl: providerBaseUrl("STT_ENDPOINT", source.STT_ENDPOINT),
    sttApiKey: source.STT_API_KEY || "local-no-key",
    ttsBaseUrl: providerBaseUrl("TTS_ENDPOINT", source.TTS_ENDPOINT),
    ttsApiKey: source.TTS_API_KEY || "local-no-key",
    voiceId: source.TTS_VOICE_ID?.trim() || "bm_george",
    language,
  });
}
