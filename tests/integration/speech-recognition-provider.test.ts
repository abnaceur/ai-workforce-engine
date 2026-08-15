import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { InMemoryEventBus } from "@1122/events";
import { HttpSTTProvider, SpeechRecognitionService } from "@1122/speech";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("HTTP STT provider boundary", () => {
  let server: Server;
  let endpoint: string;
  const requests: Array<{
    headers: Record<string, string | undefined>;
    audio: number[];
  }> = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        requests.push({
          headers: {
            authorization: request.headers.authorization,
            contentType: request.headers["content-type"],
            sourceKind: request.headers["x-1122-source-kind"] as
              | string
              | undefined,
            sourceId: request.headers["x-1122-source-id"] as string | undefined,
            language: request.headers["x-1122-language"] as string | undefined,
            timestamps: request.headers["x-1122-timestamps"] as
              | string
              | undefined,
            speakerLabels: request.headers["x-1122-speaker-labels"] as
              | string
              | undefined,
          },
          audio: [...Buffer.concat(chunks)],
        });
        const body = JSON.stringify({
          text: "قرار الاجتماع",
          language: "ar",
          confidence: 0.93,
          durationMs: 900,
          segments: [
            {
              text: "قرار الاجتماع",
              startMs: 100,
              endMs: 900,
              confidence: 0.93,
              speakerId: "participant-7",
              speakerLabel: "Participant 7",
            },
          ],
        });
        response.writeHead(200, {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        });
        response.end(body);
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as { port: number };
    endpoint = `http://127.0.0.1:${address.port}/transcribe`;
  });

  afterAll(async () => {
    server.close();
    await once(server, "close");
  });

  it("streams meeting audio and restores timestamps, confidence, and speakers", async () => {
    const provider = new HttpSTTProvider({
      id: "controlled-stt",
      endpoint,
      apiKey: "controlled-stt-token",
      mediaTypes: ["audio/ogg"],
    });
    const service = new SpeechRecognitionService(new InMemoryEventBus(), {
      providers: [provider],
      defaultProviderId: "controlled-stt",
    });
    const meetingId = randomUUID();
    const handle = service.transcribe({
      workerId: randomUUID(),
      audio: (async function* () {
        yield Uint8Array.from([1, 2]);
        yield Uint8Array.from([3, 4]);
      })(),
      mediaType: "audio/ogg",
      byteLength: 4,
      language: "ar",
      source: { kind: "meeting", id: meetingId },
    });
    const transcript = await handle.result;
    expect(transcript).toMatchObject({
      providerId: "controlled-stt",
      source: { kind: "meeting", id: meetingId },
      text: "قرار الاجتماع",
      language: "ar",
      confidence: 0.93,
      segments: [
        {
          index: 0,
          startMs: 100,
          endMs: 900,
          speakerId: "participant-7",
          speakerLabel: "Participant 7",
        },
      ],
    });
    expect(requests).toEqual([
      {
        headers: {
          authorization: "Bearer controlled-stt-token",
          contentType: "audio/ogg",
          sourceKind: "meeting",
          sourceId: meetingId,
          language: "ar",
          timestamps: "true",
          speakerLabels: "true",
        },
        audio: [1, 2, 3, 4],
      },
    ]);
  });
});
