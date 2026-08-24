import { llm } from "@livekit/agents";
import { describe, expect, it, vi } from "vitest";

import { loadVoiceAgentConfiguration } from "../apps/voice-agent/src/config.js";
import { WorkforceApiLLM } from "../apps/voice-agent/src/workforce-llm.js";

describe("realtime workforce voice agent", () => {
  it("derives OpenAI-compatible provider roots from speech endpoints", () => {
    expect(
      loadVoiceAgentConfiguration({
        WORKFORCE_API_ORIGIN: "http://127.0.0.1:3000/",
        STT_ENDPOINT: "http://127.0.0.1:19000/v1/audio/transcriptions",
        TTS_ENDPOINT: "http://127.0.0.1:18880/v1/audio/speech",
      }),
    ).toMatchObject({
      workforceApiOrigin: "http://127.0.0.1:3000",
      forceAvailable: true,
      loadThreshold: 1,
      sttBaseUrl: "http://127.0.0.1:19000/v1",
      ttsBaseUrl: "http://127.0.0.1:18880/v1",
      voiceId: "bm_george",
      language: "en",
    });
  });

  it("retains a production capacity guard", () => {
    expect(
      loadVoiceAgentConfiguration({
        NODE_ENV: "production",
        WORKFORCE_API_ORIGIN: "http://127.0.0.1:3000",
        STT_ENDPOINT: "http://127.0.0.1:19000/v1/audio/transcriptions",
        TTS_ENDPOINT: "http://127.0.0.1:18880/v1/audio/speech",
      }).loadThreshold,
    ).toBe(0.7);
    expect(
      loadVoiceAgentConfiguration({
        NODE_ENV: "production",
        WORKFORCE_API_ORIGIN: "http://127.0.0.1:3000",
        STT_ENDPOINT: "http://127.0.0.1:19000/v1/audio/transcriptions",
        TTS_ENDPOINT: "http://127.0.0.1:18880/v1/audio/speech",
      }).forceAvailable,
    ).toBe(false);
  });

  it("routes a spoken turn through the existing worker conversation API", async () => {
    const requestFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              outcome: "conversation_response",
              conversation: { id: "conversation-1" },
              message: {
                id: "message-1",
                role: "user",
                content: "What is the campaign status?",
                createdAt: "2026-08-17T10:00:00.000Z",
              },
              response: {
                id: "message-2",
                role: "assistant",
                content: "The campaign is on schedule.",
                createdAt: "2026-08-17T10:00:01.000Z",
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        ),
    );
    const workforce = new WorkforceApiLLM({
      apiOrigin: "http://127.0.0.1:3000",
      workerId: "00000000-0000-4000-8000-000000000001",
      operatorId: "operator-voice",
      operatorName: "Voice operator",
      requestFetch: requestFetch as typeof fetch,
    });
    const context = llm.ChatContext.empty();
    context.addMessage({
      role: "user",
      content: "What is the campaign status?",
    });

    await expect(
      workforce.answer(context, new AbortController().signal),
    ).resolves.toBe("The campaign is on schedule.");
    expect(requestFetch).toHaveBeenCalledOnce();
    const [, init] = requestFetch.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      operatorId: "operator-voice",
      content: "What is the campaign status?",
      attachmentIds: [],
    });
  });

  it("keeps transient workforce API failures recoverable", async () => {
    const workforce = new WorkforceApiLLM({
      apiOrigin: "http://127.0.0.1:3000",
      workerId: "00000000-0000-4000-8000-000000000001",
      operatorId: "operator-voice",
      operatorName: "Voice operator",
      requestFetch: vi.fn(async () =>
        Promise.resolve(
          new Response(
            JSON.stringify({ message: "Codex temporarily unavailable" }),
            {
              status: 503,
              headers: {
                "content-type": "application/json",
                "x-request-id": "request-1",
              },
            },
          ),
        ),
      ) as typeof fetch,
    });
    const context = llm.ChatContext.empty();
    context.addMessage({ role: "user", content: "Are you there?" });

    await expect(
      workforce.answer(context, new AbortController().signal),
    ).rejects.toMatchObject({
      name: "APIStatusError",
      statusCode: 503,
      requestId: "request-1",
      retryable: true,
    });
  });
});
