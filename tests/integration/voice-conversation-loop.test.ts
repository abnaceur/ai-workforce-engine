import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AgentRuntime } from "@1122/agent-runtime";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  HttpSTTProvider,
  HttpTTSProvider,
  SpeechRecognitionService,
  SpeechSynthesisService,
  collectAudio,
} from "@1122/speech";
import {
  AgentRuntimeVoiceReasoner,
  VoiceConversationService,
  type VoiceConversationStore,
} from "@1122/voice-conversation";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("voice conversation provider loop", () => {
  let server: Server;
  let baseUrl: string;
  const requests: Array<{
    path: string;
    authorization?: string;
    body: string | number[];
  }> = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const body = Buffer.concat(chunks);
        const path = request.url ?? "";
        requests.push({
          path,
          ...(request.headers.authorization
            ? { authorization: request.headers.authorization }
            : {}),
          body: path === "/transcribe" ? [...body] : body.toString("utf8"),
        });
        if (path === "/transcribe") {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(
            JSON.stringify({
              text: "Give me the campaign update.",
              language: "en-US",
              confidence: 0.97,
              segments: [
                {
                  text: "Give me the campaign update.",
                  startMs: 0,
                  endMs: 700,
                  confidence: 0.97,
                },
              ],
            }),
          );
          return;
        }
        response.writeHead(200, { "content-type": "audio/ogg" });
        response.write(Uint8Array.from([7, 8]));
        setTimeout(() => response.end(Uint8Array.from([9])), 5);
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    server.close();
    await once(server, "close");
  });

  it("streams user audio through STT, runtime reasoning, persistence, and TTS", async () => {
    const bus = new InMemoryEventBus();
    const events: AnyDomainEvent[] = [];
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const recognition = new SpeechRecognitionService(bus, {
      providers: [
        new HttpSTTProvider({
          id: "loop-stt",
          endpoint: `${baseUrl}/transcribe`,
          apiKey: "stt-internal-secret",
          mediaTypes: ["audio/webm"],
        }),
      ],
      defaultProviderId: "loop-stt",
    });
    const synthesis = new SpeechSynthesisService(bus, {
      providers: [
        new HttpTTSProvider({
          id: "loop-tts",
          endpoint: `${baseUrl}/synthesize`,
          apiKey: "tts-internal-secret",
          formats: ["opus"],
        }),
      ],
      defaultProviderId: "loop-tts",
    });
    const runtime: AgentRuntime = {
      descriptor: {
        provider: "controlled-runtime",
        version: "1.0.0",
        capabilities: ["structured-output"],
      },
      startTask: async (request) => ({
        id: randomUUID(),
        provider: "controlled-runtime",
        taskId: request.task.taskId,
        workerId: request.task.workerId,
        status: "completed",
        startedAt: new Date(),
        finishedAt: new Date(),
        output: { response: "The campaign has three approved drafts." },
      }),
      continueTask: async () => {
        throw new Error("not used");
      },
      cancel: async () => undefined,
    };
    const messages: Array<{ role: string; content: string }> = [];
    const store: VoiceConversationStore = {
      recordUserTranscript: async (input) => {
        messages.push({ role: "user", content: input.content });
        return { messageId: randomUUID() };
      },
      recordWorkerResponse: async (input) => {
        messages.push({ role: "assistant", content: input.content });
        return { messageId: randomUUID() };
      },
    };
    const reasoner = new AgentRuntimeVoiceReasoner(runtime, {
      build: async () => ({
        runtimeProfileId: "mounir-production",
        context: [
          { name: "WORKER", content: { name: "Mounir" } },
          { name: "DOMAIN", content: { name: "Digital Marketing" } },
        ],
      }),
    });
    const telemetry: string[] = [];
    const service = new VoiceConversationService(
      recognition,
      reasoner,
      synthesis,
      store,
      bus,
      {
        record: (measurement) => {
          telemetry.push(measurement.metric);
        },
      },
    );
    const workerId = randomUUID();
    const handle = await service.start({
      workerId,
      conversationId: randomUUID(),
      operatorId: "integration-operator",
      audio: (async function* () {
        yield Uint8Array.from([1, 2]);
        yield Uint8Array.from([3, 4]);
      })(),
      mediaType: "audio/webm",
      byteLength: 4,
      source: { kind: "microphone", id: "browser-mic-1" },
      voice: {
        id: "mounir-default",
        language: "en-US",
        settings: {
          style: "professional",
          tone: "serious",
          stability: 0.85,
          speed: 1.15,
          pitch: 0,
        },
      },
      audioFormat: "opus",
    });
    const result = await handle.result;
    expect([...(await collectAudio(result.audio))]).toEqual([7, 8, 9]);
    expect(handle.status).toBe("completed");
    expect(messages).toEqual([
      { role: "user", content: "Give me the campaign update." },
      {
        role: "assistant",
        content: "The campaign has three approved drafts.",
      },
    ]);
    expect(requests.at(-2)).toMatchObject({
      path: "/transcribe",
      authorization: "Bearer stt-internal-secret",
      body: [1, 2, 3, 4],
    });
    const tts = requests.at(-1);
    expect(tts).toMatchObject({
      path: "/synthesize",
      authorization: "Bearer tts-internal-secret",
    });
    expect(JSON.parse(String(tts?.body))).toMatchObject({
      text: "The campaign has three approved drafts.",
      format: "opus",
    });
    expect(telemetry).toContain("turn_first_audio");
    expect(JSON.stringify(events)).not.toContain("campaign update");
    expect(JSON.stringify(events)).not.toContain("approved drafts");
    expect(JSON.stringify(events)).not.toContain("internal-secret");
  });
});
