import {
  AgentSessionEventTypes,
  defineAgent,
  type JobContext,
  type JobProcess,
  voice,
} from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import * as silero from "@livekit/agents-plugin-silero";

import { loadVoiceAgentConfiguration } from "./config.js";
import { WorkforceApiLLM } from "./workforce-llm.js";

interface ProcessData {
  vad?: Awaited<ReturnType<typeof silero.VAD.load>>;
}

interface DispatchMetadata {
  readonly workerId: string;
  readonly workerName: string;
  readonly voiceId?: string;
  readonly languageCode?: "en" | "ar" | "ar-AE";
}

const VOICE_ID =
  /^(?:[abefhijpz][fm]_[a-z0-9]+|alloy|echo|fable|onyx|nova|shimmer|ash|coral|sage|verse|ballad|marin|cedar)$/u;

function dispatchMetadata(ctx: JobContext<ProcessData>): DispatchMetadata {
  let parsed: unknown;
  try {
    parsed = JSON.parse(ctx.job.metadata || "{}");
  } catch {
    throw new Error("Voice dispatch metadata is invalid");
  }
  const value = parsed as Partial<DispatchMetadata>;
  if (
    typeof value.workerId !== "string" ||
    !/^[0-9a-f-]{36}$/iu.test(value.workerId) ||
    typeof value.workerName !== "string" ||
    !value.workerName.trim()
  )
    throw new Error("Voice dispatch metadata is incomplete");
  const voiceId = value.voiceId?.trim().toLowerCase();
  if (voiceId && (voiceId.length > 64 || !VOICE_ID.test(voiceId)))
    throw new Error("Voice dispatch metadata contains an invalid voice");
  const languageCode = value.languageCode;
  if (
    languageCode !== undefined &&
    !(["en", "ar", "ar-AE"] as const).includes(languageCode)
  )
    throw new Error("Voice dispatch metadata contains an invalid language");
  return {
    workerId: value.workerId,
    workerName: value.workerName.trim(),
    ...(voiceId ? { voiceId } : {}),
    ...(languageCode ? { languageCode } : {}),
  };
}

export default defineAgent<ProcessData>({
  prewarm: async (process: JobProcess<ProcessData>) => {
    process.userData.vad = await silero.VAD.load({
      minSpeechDuration: 80,
      minSilenceDuration: 260,
      prefixPaddingDuration: 200,
      activationThreshold: 0.55,
    });
  },

  entry: async (ctx: JobContext<ProcessData>) => {
    const configuration = loadVoiceAgentConfiguration();
    const { workerId, workerName, voiceId, languageCode } = dispatchMetadata(ctx);
    const vad = ctx.proc.userData.vad ?? (await silero.VAD.load());
    const session = new voice.AgentSession({
      vad,
      stt: new openai.STT({
        apiKey: configuration.sttApiKey,
        baseURL: configuration.sttBaseUrl,
        language: languageCode?.split("-", 1)[0] ?? configuration.language,
        model: "whisper-1",
        useRealtime: false,
      }),
      llm: new WorkforceApiLLM({
        apiOrigin: configuration.workforceApiOrigin,
        workerId,
        operatorId: "operator-voice",
        operatorName: "Voice operator",
      }),
      tts: new openai.TTS({
        apiKey: configuration.ttsApiKey,
        baseURL: configuration.ttsBaseUrl,
        model: "tts-1",
        // OpenAI-compatible servers such as Kokoro accept provider-specific
        // voice IDs even though the upstream SDK narrows this field.
        voice: (voiceId ?? configuration.voiceId) as openai.TTSOptions["voice"],
        speed: 0.96,
      }),
      turnHandling: {
        turnDetection: "vad",
        endpointing: {
          mode: "fixed",
          minDelay: 260,
          maxDelay: 750,
        },
        interruption: {
          enabled: true,
          mode: "vad",
          minDuration: 180,
          minWords: 0,
          falseInterruptionTimeout: 700,
          resumeFalseInterruption: true,
        },
      },
      aecWarmupDuration: 500,
      userAwayTimeout: null,
      connOptions: {
        sttConnOptions: { timeoutMs: 120_000, maxRetry: 1 },
        llmConnOptions: { timeoutMs: 180_000, maxRetry: 0 },
        ttsConnOptions: { timeoutMs: 120_000, maxRetry: 1 },
      },
    });

    session.on(AgentSessionEventTypes.Error, (event) => {
      console.error("Realtime voice session error", {
        workerId,
        errorType: event.error.type,
      });
    });

    await session.start({
      room: ctx.room,
      record: false,
      agent: voice.Agent.create({
        instructions: `You are ${workerName}. Answer naturally in one brief spoken sentence of at most 25 words. The microphone stays open, so stop immediately when the operator begins speaking.`,
      }),
    });
    await ctx.connect();
  },
});
