import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  SpeechError,
  SpeechRecognitionService,
  normalizeAudioSource,
  type ProviderTranscriptResult,
  type STTProvider,
  type STTProviderRequest,
} from "@1122/speech";
import { describe, expect, it, vi } from "vitest";

function streamed(...chunks: number[][]): AsyncIterable<Uint8Array> {
  return (async function* () {
    for (const chunk of chunks) yield Uint8Array.from(chunk);
  })();
}

class RecordingSTTProvider implements STTProvider {
  readonly descriptor = Object.freeze({
    id: "recording-stt",
    supportsStreaming: true,
    supportsTimestamps: true,
    supportsSpeakerLabels: true,
    mediaTypes: ["audio/*"],
  });
  readonly requests: Array<{ request: STTProviderRequest; audio: number[] }> =
    [];

  async transcribe(
    request: STTProviderRequest,
  ): Promise<ProviderTranscriptResult> {
    const audio: number[] = [];
    for await (const chunk of request.audio) audio.push(...chunk);
    this.requests.push({ request, audio });
    return {
      text: "Hello from the operator.",
      language: request.language ?? "en",
      confidence: 0.96,
      durationMs: 1_200,
      segments: [
        {
          text: "Hello from the operator.",
          startMs: 0,
          endMs: 1_200,
          confidence: 0.96,
          ...(request.source.speakerId
            ? {
                speakerId: request.source.speakerId,
                speakerLabel: "Operator",
              }
            : {}),
        },
      ],
    };
  }
}

describe("speech recognition", () => {
  it("transcribes microphone audio with confidence and timestamps", async () => {
    const provider = new RecordingSTTProvider();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const service = new SpeechRecognitionService(bus, {
      providers: [provider],
      defaultProviderId: "recording-stt",
    });
    const workerId = randomUUID();
    const handle = service.transcribe({
      workerId,
      audio: streamed([1, 2], [3, 4]),
      mediaType: "audio/webm",
      byteLength: 4,
      language: "en-US",
      source: { kind: "microphone", id: "mic-session-1" },
    });
    const result = await handle.result;
    expect(result).toMatchObject({
      workerId,
      providerId: "recording-stt",
      source: { kind: "microphone", id: "mic-session-1" },
      text: "Hello from the operator.",
      language: "en-US",
      confidence: 0.96,
      segments: [
        {
          index: 0,
          startMs: 0,
          endMs: 1_200,
          confidence: 0.96,
        },
      ],
    });
    expect(provider.requests[0]).toMatchObject({
      audio: [1, 2, 3, 4],
      request: { timestamps: true, speakerLabels: false },
    });
    expect(handle.status).toBe("completed");
    expect(events.map(({ type }) => type)).toEqual([
      "transcription.started",
      "transcription.completed",
    ]);
    expect(JSON.stringify(events)).not.toContain(result.text);
  });

  it("preserves meeting speakers and accepts workspace upload identities", async () => {
    const provider = new RecordingSTTProvider();
    const service = new SpeechRecognitionService(new InMemoryEventBus(), {
      providers: [provider],
      defaultProviderId: "recording-stt",
    });
    const meetingId = randomUUID();
    const meeting = service.transcribe({
      workerId: randomUUID(),
      audio: streamed([1]),
      mediaType: "audio/ogg",
      source: {
        kind: "meeting",
        id: meetingId,
        speakerId: "participant-42",
      },
    });
    expect(await meeting.result).toMatchObject({
      source: { kind: "meeting", id: meetingId, speakerId: "participant-42" },
      segments: [{ speakerId: "participant-42", speakerLabel: "Operator" }],
    });
    expect(provider.requests[0]?.request.speakerLabels).toBe(true);

    const fileId = randomUUID();
    const upload = service.transcribe({
      workerId: randomUUID(),
      audio: streamed([2]),
      mediaType: "audio/mpeg",
      source: { kind: "upload", id: fileId },
      speakerLabels: false,
    });
    expect((await upload.result).source).toEqual({
      kind: "upload",
      id: fileId,
    });
    expect(normalizeAudioSource({ kind: "upload", id: fileId })).toEqual({
      kind: "upload",
      id: fileId,
    });
  });

  it("cancels an active provider and removes cancelled queued work", async () => {
    let signal: AbortSignal | undefined;
    const blocking: STTProvider = {
      descriptor: {
        id: "blocking-stt",
        supportsStreaming: true,
        supportsTimestamps: false,
        supportsSpeakerLabels: false,
        mediaTypes: ["audio/wav"],
      },
      transcribe: (request) => {
        signal = request.signal;
        return new Promise((_, reject) => {
          request.signal.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      },
    };
    const service = new SpeechRecognitionService(new InMemoryEventBus(), {
      providers: [blocking],
      defaultProviderId: "blocking-stt",
      maxConcurrency: 1,
      maxQueued: 1,
    });
    const input = () => ({
      workerId: randomUUID(),
      audio: streamed([1]),
      mediaType: "audio/wav",
      source: { kind: "microphone" as const, id: randomUUID() },
    });
    const active = service.transcribe(input());
    const queued = service.transcribe(input());
    const queuedRejected = expect(queued.result).rejects.toMatchObject({
      code: "STT_CANCELLED",
    });
    await queued.cancel();
    await queuedRejected;
    const replacement = service.transcribe(input());
    const replacementRejected = expect(
      replacement.result,
    ).rejects.toMatchObject({ code: "STT_CANCELLED" });
    await replacement.cancel();
    await replacementRejected;
    const activeRejected = expect(active.result).rejects.toMatchObject({
      code: "STT_CANCELLED",
    });
    await active.cancel();
    await activeRejected;
    expect(signal?.aborted).toBe(true);
    expect(active.status).toBe("cancelled");
  });

  it("aborts and reports transcription timeouts", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const provider: STTProvider = {
        descriptor: {
          id: "timeout-stt",
          supportsStreaming: true,
          supportsTimestamps: false,
          supportsSpeakerLabels: false,
          mediaTypes: ["audio/wav"],
        },
        transcribe: (request) => {
          signal = request.signal;
          return new Promise(() => undefined);
        },
      };
      const service = new SpeechRecognitionService(new InMemoryEventBus(), {
        providers: [provider],
        defaultProviderId: "timeout-stt",
        timeoutMs: 1_000,
      });
      const handle = service.transcribe({
        workerId: randomUUID(),
        audio: streamed([1]),
        mediaType: "audio/wav",
        source: { kind: "microphone", id: "mic" },
      });
      const rejected = expect(handle.result).rejects.toMatchObject({
        code: "STT_TIMEOUT",
        retryable: true,
      });
      await vi.advanceTimersByTimeAsync(1_000);
      await rejected;
      expect(signal?.aborted).toBe(true);
      expect(handle.status).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects unsafe source, audio, and provider transcript data", async () => {
    expect(() =>
      normalizeAudioSource({ kind: "upload", id: "file-id" }),
    ).toThrowError(/UUID/);
    expect(
      () =>
        new SpeechRecognitionService(new InMemoryEventBus(), {
          providers: [
            {
              descriptor: {
                id: "unsafe-stt",
                supportsStreaming: true,
                supportsTimestamps: false,
                supportsSpeakerLabels: false,
                mediaTypes: ["text/plain"],
              },
              transcribe: async () => ({ text: "unused" }),
            },
          ],
          defaultProviderId: "unsafe-stt",
        }),
    ).toThrowError(/descriptor/i);
    const invalid: STTProvider = {
      descriptor: {
        id: "invalid-stt",
        supportsStreaming: false,
        supportsTimestamps: true,
        supportsSpeakerLabels: true,
        mediaTypes: ["audio/wav"],
      },
      transcribe: async (request) => {
        let bytes = 0;
        for await (const chunk of request.audio) bytes += chunk.byteLength;
        return {
          text: bytes > 0 ? "provider-secret-transcript" : "empty",
          confidence: 9,
          segments: [],
        };
      },
    };
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const service = new SpeechRecognitionService(bus, {
      providers: [invalid],
      defaultProviderId: "invalid-stt",
      maxAudioBytes: 1_024,
    });
    expect(() =>
      service.transcribe({
        workerId: randomUUID(),
        audio: streamed([1]),
        byteLength: 1_025,
        mediaType: "audio/wav",
        source: { kind: "microphone", id: "mic" },
      }),
    ).toThrowError(/limit/i);
    expect(() =>
      service.transcribe({
        workerId: randomUUID(),
        audio: streamed([1]),
        mediaType: "video/mp4",
        source: { kind: "microphone", id: "mic" },
      }),
    ).toThrowError(SpeechError);
    const failed = service.transcribe({
      workerId: randomUUID(),
      audio: streamed([1]),
      mediaType: "audio/wav",
      source: { kind: "microphone", id: "mic" },
    });
    await expect(failed.result).rejects.toMatchObject({
      code: "STT_PROVIDER_RESPONSE",
    });
    expect(events.at(-1)).toMatchObject({
      type: "transcription.failed",
      data: { errorCode: "STT_PROVIDER_RESPONSE" },
    });
    expect(JSON.stringify(events)).not.toContain("provider-secret-transcript");

    const bounded = new SpeechRecognitionService(new InMemoryEventBus(), {
      providers: [new RecordingSTTProvider()],
      defaultProviderId: "recording-stt",
      maxAudioBytes: 1_024,
    });
    const oversized = bounded.transcribe({
      workerId: randomUUID(),
      audio: (async function* () {
        yield new Uint8Array(1_024);
        yield Uint8Array.of(1);
      })(),
      mediaType: "audio/wav",
      source: { kind: "microphone", id: "mic" },
    });
    await expect(oversized.result).rejects.toMatchObject({
      code: "STT_AUDIO_LIMIT",
    });
  });
});
