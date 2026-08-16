import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AgentRuntime } from "@1122/agent-runtime";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  EnergyVoiceActivityDetector,
  MeetingAudioPipeline,
  type MeetingAudioFrame,
  type MeetingAudioTransport,
} from "@1122/meeting-audio";
import { MeetingTurnManager } from "@1122/meeting-turns";
import {
  HttpSTTProvider,
  HttpTTSProvider,
  SpeechRecognitionService,
  SpeechSynthesisService,
} from "@1122/speech";
import {
  AgentRuntimeVoiceReasoner,
  VoiceConversationService,
  type VoiceAgentContext,
  type VoiceConversationStore,
} from "@1122/voice-conversation";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("meeting audio provider pipeline", () => {
  let server: Server;
  let baseUrl: string;
  const requests: Array<{
    path: string;
    authorization?: string;
    body: Uint8Array | string;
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
          body:
            path === "/meeting-stt"
              ? new Uint8Array(body)
              : body.toString("utf8"),
        });
        if (path === "/meeting-stt") {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(
            JSON.stringify({
              text: "Please summarize the campaign decision.",
              language: "en-US",
              confidence: 0.99,
              segments: [
                {
                  text: "Please summarize the campaign decision.",
                  startMs: 0,
                  endMs: 80,
                  confidence: 0.99,
                  speakerId: "participant-operator",
                },
              ],
            }),
          );
          return;
        }
        response.writeHead(200, { "content-type": "audio/ogg" });
        response.write(Uint8Array.from([21, 22]));
        response.end(Uint8Array.from([23]));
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

  it("runs meeting PCM through VAD, HTTP STT, agent context, HTTP TTS, and transport playback", async () => {
    const bus = new InMemoryEventBus();
    const events: AnyDomainEvent[] = [];
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const recognition = new SpeechRecognitionService(bus, {
      providers: [
        new HttpSTTProvider({
          id: "meeting-stt",
          endpoint: `${baseUrl}/meeting-stt`,
          apiKey: "meeting-stt-internal",
          mediaTypes: ["audio/L16"],
        }),
      ],
      defaultProviderId: "meeting-stt",
    });
    const synthesis = new SpeechSynthesisService(bus, {
      providers: [
        new HttpTTSProvider({
          id: "meeting-tts",
          endpoint: `${baseUrl}/meeting-tts`,
          apiKey: "meeting-tts-internal",
          formats: ["opus"],
        }),
      ],
      defaultProviderId: "meeting-tts",
    });
    const runtime: AgentRuntime = {
      descriptor: {
        provider: "meeting-controlled-runtime",
        version: "1.0.0",
        capabilities: ["structured-output"],
      },
      startTask: async (request) => ({
        id: randomUUID(),
        provider: "meeting-controlled-runtime",
        taskId: request.task.taskId,
        workerId: request.task.workerId,
        status: "completed",
        startedAt: new Date(),
        finishedAt: new Date(),
        output: {
          response: "The campaign was approved for publication tomorrow.",
        },
      }),
      continueTask: async () => {
        throw new Error("not used");
      },
      cancel: async () => undefined,
    };
    const messages: Array<{ role: string; content: string }> = [];
    const conversations: VoiceConversationStore = {
      recordUserTranscript: async (input) => {
        messages.push({ role: "user", content: input.content });
        return { messageId: randomUUID() };
      },
      recordWorkerResponse: async (input) => {
        messages.push({ role: "assistant", content: input.content });
        return { messageId: randomUUID() };
      },
    };
    const voice = new VoiceConversationService(
      recognition,
      new AgentRuntimeVoiceReasoner(runtime, {
        build: async (): Promise<VoiceAgentContext> => ({
          runtimeProfileId: "mounir-production",
          context: [
            { name: "WORKER", content: { name: "Mounir" } },
            { name: "MEETING", content: { objective: "Campaign review" } },
          ],
        }),
      }),
      synthesis,
      conversations,
      bus,
      { record: () => undefined },
    );
    const meetingId = randomUUID();
    const workerId = randomUUID();
    const played: number[] = [];
    const pcm = (amplitude: number): Uint8Array => {
      const bytes = new Uint8Array(640);
      const view = new DataView(bytes.buffer);
      for (let offset = 0; offset < bytes.byteLength; offset += 2)
        view.setInt16(offset, amplitude, true);
      return bytes;
    };
    const values = [5_000, 5_000, 0, 0];
    const frames: MeetingAudioFrame[] = values.map((amplitude, sequence) => ({
      meetingId,
      participantId: "participant-operator",
      sequence,
      capturedAtMs: sequence * 20,
      sampleRateHz: 16_000,
      channels: 1,
      pcm16: pcm(amplitude),
      origin: "remote",
    }));
    const transport: MeetingAudioTransport = {
      receive: async function* () {
        yield* frames;
      },
      send: async (request) => {
        for await (const chunk of request.audio) played.push(...chunk);
      },
    };
    const pipeline = new MeetingAudioPipeline(
      transport,
      new EnergyVoiceActivityDetector({ rmsThreshold: 0.02 }),
      voice,
      bus,
      {
        minSpeechFrames: 2,
        endSilenceFrames: 2,
        turnArbiter: new MeetingTurnManager(bus, {
          meetingId,
          workerId,
          silenceThresholdMs: 0,
          interruptionSpeechMs: 100,
        }),
      },
    );
    const session = pipeline.start({
      meetingId,
      workerId,
      workerParticipantId: "participant-mounir",
      conversationId: randomUUID(),
      participantOperatorId: (participantId) =>
        participantId === "participant-operator" ? "operator-1122" : undefined,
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
    await session.done;

    expect(messages).toEqual([
      { role: "user", content: "Please summarize the campaign decision." },
      {
        role: "assistant",
        content: "The campaign was approved for publication tomorrow.",
      },
    ]);
    expect(played).toEqual([21, 22, 23]);
    const sttRequest = requests.at(-2);
    expect(sttRequest).toMatchObject({
      path: "/meeting-stt",
      authorization: "Bearer meeting-stt-internal",
    });
    expect(sttRequest?.body).toBeInstanceOf(Uint8Array);
    expect((sttRequest?.body as Uint8Array).byteLength).toBe(2_560);
    const ttsRequest = requests.at(-1);
    expect(ttsRequest).toMatchObject({
      path: "/meeting-tts",
      authorization: "Bearer meeting-tts-internal",
    });
    expect(JSON.parse(String(ttsRequest?.body))).toMatchObject({
      text: "The campaign was approved for publication tomorrow.",
      format: "opus",
    });
    expect(events.map(({ type }) => type)).toEqual(
      expect.arrayContaining([
        "meeting.audio.receiving",
        "meeting.audio.utterance",
        "meeting.turn.state",
        "transcription.started",
        "transcription.completed",
        "voice.turn.thinking",
        "speech.started",
        "meeting.audio.sending",
        "speech.completed",
        "voice.turn.completed",
        "meeting.audio.sent",
      ]),
    );
    expect(JSON.stringify(events)).not.toContain("campaign decision");
    expect(JSON.stringify(events)).not.toContain("internal");
  });
});
