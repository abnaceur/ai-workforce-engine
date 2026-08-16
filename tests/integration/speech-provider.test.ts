import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  HttpTTSProvider,
  SpeechSynthesisService,
  collectAudio,
} from "@1122/speech";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("HTTP TTS provider boundary", () => {
  let server: Server;
  let endpoint: string;
  const requests: Array<{ authorization?: string; body: unknown }> = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        requests.push({
          ...(request.headers.authorization
            ? { authorization: request.headers.authorization }
            : {}),
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
        });
        response.writeHead(200, {
          "content-type": "audio/mpeg",
          "x-1122-audio-duration-ms": "800",
          "x-1122-visemes": JSON.stringify([
            { viseme: "PP", startMs: 0, endMs: 120 },
            { viseme: "aa", startMs: 120, endMs: 700, weight: 0.9 },
          ]),
        });
        response.write(Buffer.from([1, 2]));
        setTimeout(() => response.end(Buffer.from([3, 4])), 10);
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as { port: number };
    endpoint = `http://127.0.0.1:${address.port}/synthesize`;
  });

  afterAll(async () => {
    server.close();
    await once(server, "close");
  });

  it("sends structured voice settings and consumes a real streamed response", async () => {
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const provider = new HttpTTSProvider({
      id: "controlled",
      endpoint,
      apiKey: "controlled-test-token",
      formats: ["mp3"],
    });
    const service = new SpeechSynthesisService(bus, {
      providers: [provider],
      defaultProviderId: "controlled",
    });
    const workerId = randomUUID();
    const handle = service.synthesize({
      workerId,
      text: "A real provider contract request",
      voice: {
        id: "mounir-default",
        language: "en",
        settings: {
          style: "professional",
          tone: "serious",
          stability: 0.9,
          speed: 1.12,
          pitch: -0.05,
        },
      },
    });
    const result = await handle.result;
    expect(result).toMatchObject({
      workerId,
      providerId: "controlled",
      voiceId: "mounir-default",
      contentType: "audio/mpeg",
      format: "mp3",
      durationMs: 800,
      visemes: [
        { viseme: "PP", startMs: 0, endMs: 120 },
        { viseme: "aa", startMs: 120, endMs: 700, weight: 0.9 },
      ],
    });
    expect([...(await collectAudio(result))]).toEqual([1, 2, 3, 4]);
    expect(requests).toEqual([
      expect.objectContaining({
        authorization: "Bearer controlled-test-token",
        body: expect.objectContaining({
          text: "A real provider contract request",
          format: "mp3",
          stream: true,
          voice: expect.objectContaining({
            language: "en",
            settings: expect.objectContaining({ speed: 1.12 }),
          }),
        }),
      }),
    ]);
    expect(events.map(({ type }) => type)).toEqual([
      "speech.started",
      "speech.completed",
    ]);
    expect(JSON.stringify(events)).not.toContain("controlled-test-token");
  });
});
