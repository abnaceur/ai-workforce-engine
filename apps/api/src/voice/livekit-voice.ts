import { randomUUID } from "node:crypto";

import {
  AccessToken,
  RoomAgentDispatch,
  RoomConfiguration,
  TrackSource,
} from "livekit-server-sdk";
import { selectableVoiceId } from "../speech/speech-synthesis.js";
import type { WorkerLanguageCode } from "@1122/worker-protocol";

export interface LiveKitVoiceConfiguration {
  readonly serverUrl?: string;
  readonly apiKey?: string;
  readonly apiSecret?: string;
  readonly agentName: string;
  readonly tokenTtlSeconds: number;
}

export interface RealtimeVoiceStatus {
  readonly provider: "livekit";
  readonly configured: boolean;
  readonly ready: boolean;
  readonly agentName: string;
  readonly message: string;
}

export interface RealtimeVoiceSession {
  readonly provider: "livekit";
  readonly serverUrl: string;
  readonly roomName: string;
  readonly participantToken: string;
  readonly expiresInSeconds: number;
}

export class RealtimeVoiceUnavailableError extends Error {
  readonly code = "REALTIME_VOICE_NOT_CONFIGURED";

  constructor() {
    super("Continuous voice is not configured");
    this.name = "RealtimeVoiceUnavailableError";
  }
}

const IDENTIFIER = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/iu;

export function loadLiveKitVoiceConfiguration(
  source: Readonly<Record<string, string | undefined>> = process.env,
): LiveKitVoiceConfiguration {
  const serverUrl = source.LIVEKIT_URL?.trim();
  const apiKey = source.LIVEKIT_API_KEY?.trim();
  const apiSecret = source.LIVEKIT_API_SECRET;
  const configured = [serverUrl, apiKey, apiSecret].some(Boolean);
  if (configured && (!serverUrl || !apiKey || !apiSecret))
    throw new Error(
      "LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET must be configured together",
    );
  if (serverUrl) {
    let parsed: URL | undefined;
    try {
      parsed = new URL(serverUrl);
    } catch {
      // Report the same stable validation message below.
    }
    if (!parsed || !["ws:", "wss:"].includes(parsed.protocol))
      throw new Error("LIVEKIT_URL must be an absolute ws:// or wss:// URL");
    if (source.NODE_ENV === "production" && parsed.protocol !== "wss:")
      throw new Error("LIVEKIT_URL must use wss:// in production");
  }
  if (apiKey && (apiKey.length > 200 || !/^[A-Za-z0-9_-]+$/u.test(apiKey)))
    throw new Error("LIVEKIT_API_KEY is invalid");
  if (
    apiSecret &&
    (apiSecret.length > 8_192 ||
      (source.NODE_ENV === "production" && apiSecret.length < 32))
  )
    throw new Error(
      "LIVEKIT_API_SECRET must contain at least 32 characters in production",
    );
  const agentName = source.LIVEKIT_AGENT_NAME?.trim() || "workforce-voice";
  if (agentName.length > 100 || !IDENTIFIER.test(agentName))
    throw new Error("LIVEKIT_AGENT_NAME is invalid");
  const tokenTtlSeconds = Number(source.LIVEKIT_TOKEN_TTL_SECONDS ?? "300");
  if (
    !Number.isSafeInteger(tokenTtlSeconds) ||
    tokenTtlSeconds < 60 ||
    tokenTtlSeconds > 3_600
  )
    throw new Error("LIVEKIT_TOKEN_TTL_SECONDS must be between 60 and 3600");
  return Object.freeze({
    ...(serverUrl ? { serverUrl } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(apiSecret ? { apiSecret } : {}),
    agentName,
    tokenTtlSeconds,
  });
}

export class LiveKitVoiceService {
  constructor(private readonly configuration: LiveKitVoiceConfiguration) {}

  status(): RealtimeVoiceStatus {
    const configured = Boolean(
      this.configuration.serverUrl &&
      this.configuration.apiKey &&
      this.configuration.apiSecret,
    );
    return Object.freeze({
      provider: "livekit",
      configured,
      ready: configured,
      agentName: this.configuration.agentName,
      message: configured
        ? "Continuous, interruptible voice is configured."
        : "Continuous voice is not configured; push-to-talk remains available.",
    });
  }

  async createSession(
    workerId: string,
    workerName: string,
    requestedVoiceId?: unknown,
    languageCode: WorkerLanguageCode = "en",
  ): Promise<RealtimeVoiceSession> {
    const { serverUrl, apiKey, apiSecret, agentName, tokenTtlSeconds } =
      this.configuration;
    if (!serverUrl || !apiKey || !apiSecret)
      throw new RealtimeVoiceUnavailableError();
    const voiceId = requestedVoiceId
      ? selectableVoiceId(requestedVoiceId)
      : "bm_george";
    const roomName = `voice-${workerId}-${randomUUID()}`;
    const participantIdentity = `operator-${randomUUID()}`;
    const token = new AccessToken(apiKey, apiSecret, {
      identity: participantIdentity,
      name: "Operator",
      metadata: JSON.stringify({ role: "operator", workerId }),
      ttl: tokenTtlSeconds,
    });
    token.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE],
      canPublishData: true,
      canSubscribe: true,
    });
    token.roomConfig = new RoomConfiguration({
      name: roomName,
      maxParticipants: 2,
      emptyTimeout: 60,
      departureTimeout: 20,
      agents: [
        new RoomAgentDispatch({
          agentName,
          metadata: JSON.stringify({ workerId, workerName, voiceId, languageCode }),
        }),
      ],
    });
    return Object.freeze({
      provider: "livekit",
      serverUrl,
      roomName,
      participantToken: await token.toJwt(),
      expiresInSeconds: tokenTtlSeconds,
    });
  }
}
