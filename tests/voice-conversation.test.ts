import { randomUUID } from "node:crypto";
import type {
  AgentRun,
  AgentRuntime,
  StartAgentTaskRequest,
} from "@1122/agent-runtime";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  SpeechRecognitionService,
  SpeechSynthesisService,
  collectAudio,
  type ProviderAudioResult,
  type ProviderTranscriptResult,
  type STTProvider,
  type TTSProvider,
  type VoiceProfile,
} from "@1122/speech";
import {
  AgentRuntimeVoiceReasoner,
  ConversationServiceVoiceStore,
  VoiceConversationService,
  type VoiceConversationStore,
  type VoiceAgentContext,
  type VoiceLatencyMeasurement,
  type VoiceReasoningPort,
} from "@1122/voice-conversation";
import { describe, expect, it } from "vitest";

const voice: VoiceProfile = {
  id: "mounir-professional",
  language: "en-US",
  settings: {
    style: "professional",
    tone: "serious",
    stability: 0.8,
    speed: 1.15,
    pitch: 0,
  },
};

function audio(...bytes: number[]): AsyncIterable<Uint8Array> {
  return (async function* () {
    yield Uint8Array.from(bytes);
  })();
}

class MemoryConversationStore implements VoiceConversationStore {
  readonly messages: Array<{
    role: "user" | "assistant";
    content: string;
    runId?: string;
    transcriptionId?: string;
  }> = [];
  async recordUserTranscript(input: {
    content: string;
    transcriptionId: string;
  }): Promise<{ messageId: string }> {
    this.messages.push({
      role: "user",
      content: input.content,
      transcriptionId: input.transcriptionId,
    });
    return { messageId: randomUUID() };
  }
  async recordWorkerResponse(input: {
    content: string;
    runId: string;
  }): Promise<{ messageId: string }> {
    this.messages.push({
      role: "assistant",
      content: input.content,
      runId: input.runId,
    });
    return { messageId: randomUUID() };
  }
}

function sttProvider(text = "What should we publish today?"): STTProvider {
  return {
    descriptor: {
      id: "voice-stt",
      supportsStreaming: true,
      supportsTimestamps: true,
      supportsSpeakerLabels: false,
      mediaTypes: ["audio/webm"],
    },
    transcribe: async (request): Promise<ProviderTranscriptResult> => {
      for await (const chunk of request.audio) {
        if (chunk.byteLength === 0) throw new Error("empty input");
      }
      return {
        text,
        language: "en-US",
        confidence: 0.98,
        segments: [{ text, startMs: 0, endMs: 800, confidence: 0.98 }],
      };
    },
  };
}

function ttsProvider(signalSink?: (signal: AbortSignal) => void): TTSProvider {
  return {
    descriptor: {
      id: "voice-tts",
      supportsStreaming: true,
      formats: ["opus"],
    },
    synthesize: async (request): Promise<ProviderAudioResult> => {
      signalSink?.(request.signal);
      return {
        format: "opus",
        contentType: "audio/ogg; codecs=opus",
        stream: (async function* () {
          yield Uint8Array.from([10, 20]);
          yield Uint8Array.from([30]);
        })(),
      };
    },
  };
}

function serviceFixture(
  reasoning?: VoiceReasoningPort,
  provider: TTSProvider = ttsProvider(),
) {
  const events: AnyDomainEvent[] = [];
  const bus = new InMemoryEventBus();
  bus.subscribeAll((event) => {
    events.push(event);
  });
  const recognition = new SpeechRecognitionService(bus, {
    providers: [sttProvider()],
    defaultProviderId: "voice-stt",
  });
  const synthesis = new SpeechSynthesisService(bus, {
    providers: [provider],
    defaultProviderId: "voice-tts",
  });
  const conversations = new MemoryConversationStore();
  const latency: VoiceLatencyMeasurement[] = [];
  const responder: VoiceReasoningPort = reasoning ?? {
    respond: async () => ({
      runId: randomUUID(),
      text: "Three verified education-AI opportunities are ready.",
    }),
  };
  return {
    events,
    conversations,
    latency,
    service: new VoiceConversationService(
      recognition,
      responder,
      synthesis,
      conversations,
      bus,
      {
        record: (measurement) => {
          latency.push(measurement);
        },
      },
    ),
  };
}

function turnInput(workerId = randomUUID()) {
  return {
    workerId,
    conversationId: randomUUID(),
    operatorId: "operator-1122",
    audio: audio(1, 2, 3),
    mediaType: "audio/webm",
    byteLength: 3,
    language: "en-US",
    source: { kind: "microphone" as const, id: randomUUID() },
    voice,
    audioFormat: "opus" as const,
  };
}

describe("voice conversation", () => {
  it("persists voice messages through the canonical conversation service shape", async () => {
    const writes: Array<{ authorType: string; role: string; content: string }> =
      [];
    const store = new ConversationServiceVoiceStore({
      addMessage: async (_workerId, _conversationId, input) => {
        writes.push(input);
        return {
          id: randomUUID(),
          role: input.role,
          content: input.content,
          author: {
            id: randomUUID(),
            type: input.authorType,
            participantId: input.authorId,
            displayName: input.authorId,
            joinedAt: new Date(),
          },
          toolCalls: [],
          attachments: [],
          createdAt: new Date(),
        };
      },
    });
    const workerId = randomUUID();
    const conversationId = randomUUID();
    await store.recordUserTranscript({
      workerId,
      conversationId,
      operatorId: "operator-1122",
      content: "Operator transcript",
      transcriptionId: randomUUID(),
    });
    await store.recordWorkerResponse({
      workerId,
      conversationId,
      content: "Worker response",
      runId: randomUUID(),
    });
    expect(writes).toEqual([
      expect.objectContaining({
        authorType: "operator",
        role: "user",
        content: "Operator transcript",
      }),
      expect.objectContaining({
        authorType: "worker",
        authorId: workerId,
        role: "assistant",
        content: "Worker response",
      }),
    ]);
  });

  it("runs STT, persistence, reasoning, TTS, telemetry, and state events", async () => {
    const fixture = serviceFixture();
    const handle = await fixture.service.start(turnInput());
    const result = await handle.result;
    expect(result.transcript).toMatchObject({
      text: "What should we publish today?",
      confidence: 0.98,
    });
    expect(result.response.text).toBe(
      "Three verified education-AI opportunities are ready.",
    );
    expect([...(await collectAudio(result.audio))]).toEqual([10, 20, 30]);
    expect(handle.status).toBe("completed");
    expect(fixture.conversations.messages).toEqual([
      expect.objectContaining({
        role: "user",
        content: "What should we publish today?",
      }),
      expect.objectContaining({
        role: "assistant",
        content: "Three verified education-AI opportunities are ready.",
      }),
    ]);
    expect(fixture.latency.map(({ metric }) => metric)).toEqual([
      "stt",
      "reasoning",
      "tts_first_audio",
      "turn_first_audio",
      "turn_total",
    ]);
    expect(
      fixture.events
        .map(({ type }) => type)
        .filter((type) => type.startsWith("voice.turn")),
    ).toEqual([
      "voice.turn.listening",
      "voice.turn.thinking",
      "voice.turn.speaking",
      "voice.turn.completed",
    ]);
    expect(JSON.stringify(fixture.events)).not.toContain(
      "What should we publish",
    );
    expect(JSON.stringify(fixture.events)).not.toContain("Three verified");
  });

  it("interrupts active reasoning before accepting a new user turn", async () => {
    let calls = 0;
    let firstSignal: AbortSignal | undefined;
    const reasoning: VoiceReasoningPort = {
      respond: (request) => {
        calls += 1;
        if (calls > 1)
          return Promise.resolve({ runId: randomUUID(), text: "New response" });
        firstSignal = request.signal;
        return new Promise((_, reject) => {
          request.signal.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      },
    };
    const fixture = serviceFixture(reasoning);
    const workerId = randomUUID();
    const first = await fixture.service.start(turnInput(workerId));
    const firstRejected = expect(first.result).rejects.toMatchObject({
      code: "VOICE_INTERRUPTED",
    });
    while (!firstSignal) await new Promise((resolve) => setTimeout(resolve, 0));
    const second = await fixture.service.start(turnInput(workerId));
    await firstRejected;
    expect(firstSignal.aborted).toBe(true);
    expect(first.status).toBe("interrupted");
    const secondResult = await second.result;
    await collectAudio(secondResult.audio);
    expect(second.status).toBe("completed");
    expect(
      fixture.events.filter(({ type }) => type === "voice.turn.interrupted"),
    ).toHaveLength(1);
  });

  it("stops active speech immediately when the user interrupts", async () => {
    let providerSignal: AbortSignal | undefined;
    const provider: TTSProvider = {
      descriptor: {
        id: "voice-tts",
        supportsStreaming: true,
        formats: ["opus"],
      },
      synthesize: async (request) => {
        providerSignal = request.signal;
        return {
          format: "opus",
          contentType: "audio/ogg; codecs=opus",
          stream: (async function* () {
            yield Uint8Array.of(1);
            if (request.signal.aborted)
              throw new DOMException("aborted", "AbortError");
            await new Promise<void>((_, reject) => {
              request.signal.addEventListener(
                "abort",
                () => reject(new DOMException("aborted", "AbortError")),
                { once: true },
              );
            });
          })(),
        };
      },
    };
    const fixture = serviceFixture(undefined, provider);
    const handle = await fixture.service.start(turnInput());
    const result = await handle.result;
    const playback = result.audio.stream[Symbol.asyncIterator]();
    await expect(playback.next()).resolves.toMatchObject({
      done: false,
      value: Uint8Array.of(1),
    });
    await expect(handle.interrupt()).resolves.toBe(true);
    expect(providerSignal?.aborted).toBe(true);
    expect(handle.status).toBe("interrupted");
    await expect(playback.next()).rejects.toMatchObject({
      code: "TTS_CANCELLED",
    });
  });

  it("fails closed for invalid identity and unsafe reasoning output", async () => {
    const fixture = serviceFixture({
      respond: async () => ({ runId: "not-a-uuid", text: "secret output" }),
    });
    await expect(
      fixture.service.start({ ...turnInput(), workerId: "worker" }),
    ).rejects.toThrowError(/UUID/);
    const handle = await fixture.service.start(turnInput());
    await expect(handle.result).rejects.toMatchObject({
      code: "VOICE_REASONING_RESPONSE",
    });
    expect(handle.status).toBe("failed");
    expect(fixture.conversations.messages).toHaveLength(1);
    expect(JSON.stringify(fixture.events)).not.toContain("secret output");
  });

  it("adapts structured AgentRuntime output without prompt concatenation", async () => {
    let received: StartAgentTaskRequest | undefined;
    const runId = randomUUID();
    const runtime: AgentRuntime = {
      descriptor: {
        provider: "deterministic-voice",
        version: "1.0.0",
        capabilities: ["structured-output"],
      },
      startTask: async (request): Promise<AgentRun> => {
        received = request;
        return {
          id: runId,
          provider: "deterministic-voice",
          taskId: request.task.taskId,
          workerId: request.task.workerId,
          status: "completed",
          startedAt: new Date(),
          finishedAt: new Date(),
          output: { response: "A structured runtime response." },
        };
      },
      continueTask: async () => {
        throw new Error("unused");
      },
      cancel: async () => undefined,
    };
    const reasoner = new AgentRuntimeVoiceReasoner(runtime, {
      build: async (): Promise<VoiceAgentContext> => ({
        runtimeProfileId: "mounir-runtime",
        context: [
          { name: "WORKER", content: { name: "Mounir" } },
          { name: "CONVERSATION", content: { recentMessages: 4 } },
        ],
      }),
    });
    const fixture = serviceFixture(reasoner);
    const handle = await fixture.service.start(turnInput());
    const result = await handle.result;
    await collectAudio(result.audio);
    expect(result.response).toEqual({
      runId,
      text: "A structured runtime response.",
    });
    expect(received?.context.map(({ name }) => name)).toEqual([
      "WORKER",
      "CONVERSATION",
    ]);
    expect(received?.task.input).toMatchObject({
      source: "voice_conversation",
      transcriptionId: result.transcript.transcriptionId,
    });
  });
});
