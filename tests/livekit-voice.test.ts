import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";

import {
  LiveKitVoiceService,
  RealtimeVoiceUnavailableError,
  loadLiveKitVoiceConfiguration,
} from "../apps/api/src/voice/livekit-voice.js";

const WORKER_ID = "00000000-0000-4000-8000-000000000001";

describe("LiveKit realtime voice", () => {
  it("stays disabled unless the complete credential set is configured", async () => {
    const service = new LiveKitVoiceService(
      loadLiveKitVoiceConfiguration({ NODE_ENV: "test" }),
    );

    expect(service.status()).toMatchObject({
      provider: "livekit",
      configured: false,
      ready: false,
    });
    await expect(
      service.createSession(WORKER_ID, "Mounir"),
    ).rejects.toBeInstanceOf(RealtimeVoiceUnavailableError);
    expect(() =>
      loadLiveKitVoiceConfiguration({
        NODE_ENV: "test",
        LIVEKIT_URL: "ws://127.0.0.1:17880",
      }),
    ).toThrow(/configured together/i);
  });

  it("issues a least-privilege room token with an explicit worker dispatch", async () => {
    const service = new LiveKitVoiceService({
      serverUrl: "ws://127.0.0.1:17880",
      apiKey: "devkey",
      apiSecret: "secret",
      agentName: "workforce-voice",
      tokenTtlSeconds: 300,
    });

    const session = await service.createSession(WORKER_ID, "Mounir");
    const claims = await new TokenVerifier("devkey", "secret").verify(
      session.participantToken,
    );

    expect(session.serverUrl).toBe("ws://127.0.0.1:17880");
    expect(session.roomName).toMatch(
      /^voice-00000000-0000-4000-8000-000000000001-/u,
    );
    expect(claims.video).toEqual({
      room: session.roomName,
      roomJoin: true,
      canPublish: true,
      canPublishSources: ["microphone"],
      canPublishData: true,
      canSubscribe: true,
    });
    expect(claims.roomConfig?.maxParticipants).toBe(2);
    expect(claims.roomConfig?.agents).toHaveLength(1);
    expect(claims.roomConfig?.agents[0]).toMatchObject({
      agentName: "workforce-voice",
    });
    expect(JSON.parse(claims.roomConfig?.agents[0]?.metadata ?? "{}")).toEqual({
      workerId: WORKER_ID,
      workerName: "Mounir",
      voiceId: "bm_george",
      languageCode: "en",
    });
  });

  it("carries a validated selected voice into the agent dispatch", async () => {
    const service = new LiveKitVoiceService({
      serverUrl: "ws://127.0.0.1:17880",
      apiKey: "devkey",
      apiSecret: "secret",
      agentName: "workforce-voice",
      tokenTtlSeconds: 300,
    });

    const session = await service.createSession(
      WORKER_ID,
      "Mounir",
      "am_michael",
      "ar-AE",
    );
    const claims = await new TokenVerifier("devkey", "secret").verify(
      session.participantToken,
    );
    expect(JSON.parse(claims.roomConfig?.agents[0]?.metadata ?? "{}")).toMatchObject({
      voiceId: "am_michael",
      languageCode: "ar-AE",
    });
    await expect(
      service.createSession(WORKER_ID, "Mounir", "../../bad"),
    ).rejects.toMatchObject({ code: "TTS_VOICE_INVALID" });
  });

  it("requires encrypted signaling and a strong secret in production", () => {
    expect(() =>
      loadLiveKitVoiceConfiguration({
        NODE_ENV: "production",
        LIVEKIT_URL: "ws://voice.example.test",
        LIVEKIT_API_KEY: "production-key",
        LIVEKIT_API_SECRET: "short",
      }),
    ).toThrow(/wss/i);
    expect(() =>
      loadLiveKitVoiceConfiguration({
        NODE_ENV: "production",
        LIVEKIT_URL: "wss://voice.example.test",
        LIVEKIT_API_KEY: "production-key",
        LIVEKIT_API_SECRET: "short",
      }),
    ).toThrow(/32 characters/i);
  });
});
