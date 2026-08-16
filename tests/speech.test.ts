import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { InMemoryEventBus, type AnyDomainEvent } from "@1122/events";
import {
  SpeechError,
  SpeechSynthesisService,
  HttpTTSProvider,
  collectAudio,
  normalizeVoiceProfile,
  type ProviderAudioResult,
  type TTSProvider,
  type TTSProviderRequest,
  type VoiceProfile,
} from "@1122/speech";
import { describe, expect, it, vi } from "vitest";

const voice: VoiceProfile = {
  id: "operator-test",
  language: "en-US",
  settings: {
    style: "professional",
    tone: "steady",
    stability: 0.9,
    speed: 1.1,
    pitch: 0,
  },
};

function audio(...chunks: number[][]): ProviderAudioResult {
  return {
    contentType: "audio/mpeg",
    format: "mp3",
    stream: (async function* () {
      for (const chunk of chunks) yield Uint8Array.from(chunk);
    })(),
  };
}

class RecordingProvider implements TTSProvider {
  readonly descriptor = Object.freeze({
    id: "recording",
    supportsStreaming: true,
    formats: ["mp3" as const],
  });
  readonly requests: TTSProviderRequest[] = [];
  async synthesize(request: TTSProviderRequest): Promise<ProviderAudioResult> {
    this.requests.push(request);
    return audio([1, 2], [3]);
  }
}

describe("speech synthesis", () => {
  it("loads Mounir's provider-neutral professional voice profile", async () => {
    const configured = JSON.parse(
      await readFile("workers/mounir/voice.json", "utf8"),
    ) as unknown;
    expect(normalizeVoiceProfile(configured)).toEqual({
      id: "mounir-default",
      language: "en",
      settings: {
        style: "professional",
        tone: "serious",
        stability: 0.9,
        speed: 1.12,
        pitch: -0.05,
      },
    });
  });

  it("streams audio and holds queue concurrency until consumption completes", async () => {
    const provider = new RecordingProvider();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const service = new SpeechSynthesisService(bus, {
      providers: [provider],
      defaultProviderId: "recording",
      maxConcurrency: 1,
    });
    const first = service.synthesize({
      workerId: randomUUID(),
      text: "First response",
      voice,
    });
    const second = service.synthesize({
      workerId: randomUUID(),
      text: "Second response",
      voice,
    });
    const firstAudio = await first.result;
    expect(first.status).toBe("streaming");
    expect(second.status).toBe("queued");
    expect(provider.requests).toHaveLength(1);
    expect([...(await collectAudio(firstAudio))]).toEqual([1, 2, 3]);
    expect(first.status).toBe("completed");
    const secondAudio = await second.result;
    expect(provider.requests).toHaveLength(2);
    await collectAudio(secondAudio);
    expect(events.map(({ type }) => type)).toEqual([
      "speech.started",
      "speech.completed",
      "speech.started",
      "speech.completed",
    ]);
    expect(JSON.stringify(events)).not.toContain("First response");
  });

  it("preserves validated provider viseme timestamps for avatar playback", async () => {
    const provider: TTSProvider = {
      descriptor: {
        id: "viseme-provider",
        supportsStreaming: true,
        formats: ["mp3"],
      },
      synthesize: async () => ({
        ...audio([1]),
        durationMs: 500,
        visemes: [
          { viseme: "PP", startMs: 0, endMs: 100, weight: 0.8 },
          { viseme: "aa", startMs: 100, endMs: 450 },
        ],
      }),
    };
    const service = new SpeechSynthesisService(new InMemoryEventBus(), {
      providers: [provider],
      defaultProviderId: "viseme-provider",
    });
    const result = await service.synthesize({
      workerId: randomUUID(),
      text: "Timed speech",
      voice,
    }).result;
    expect(result.visemes).toEqual([
      { viseme: "PP", startMs: 0, endMs: 100, weight: 0.8 },
      { viseme: "aa", startMs: 100, endMs: 450 },
    ]);
    expect(Object.isFrozen(result.visemes)).toBe(true);
    await collectAudio(result);

    const unsafe: TTSProvider = {
      ...provider,
      descriptor: { ...provider.descriptor, id: "unsafe-viseme-provider" },
      synthesize: async () => ({
        ...audio([1]),
        durationMs: 100,
        visemes: [{ viseme: "aa", startMs: 0, endMs: 900 }],
      }),
    };
    const unsafeService = new SpeechSynthesisService(new InMemoryEventBus(), {
      providers: [unsafe],
      defaultProviderId: "unsafe-viseme-provider",
    });
    await expect(
      unsafeService.synthesize({
        workerId: randomUUID(),
        text: "Unsafe timing",
        voice,
      }).result,
    ).rejects.toMatchObject({ code: "TTS_PROVIDER_RESPONSE" });
  });

  it("cancels queued work without reducing an active queue slot", async () => {
    const provider = new RecordingProvider();
    const events: AnyDomainEvent[] = [];
    const bus = new InMemoryEventBus();
    bus.subscribeAll((event) => {
      events.push(event);
    });
    const service = new SpeechSynthesisService(bus, {
      providers: [provider],
      defaultProviderId: "recording",
      maxConcurrency: 1,
    });
    const first = service.synthesize({
      workerId: randomUUID(),
      text: "First",
      voice,
    });
    const second = service.synthesize({
      workerId: randomUUID(),
      text: "Second",
      voice,
    });
    const rejected = expect(second.result).rejects.toMatchObject({
      code: "TTS_CANCELLED",
    });
    expect(await second.cancel()).toBe(true);
    await rejected;
    expect(second.status).toBe("cancelled");
    const replacement = service.synthesize({
      workerId: randomUUID(),
      text: "Replacement",
      voice,
    });
    const replacementRejected = expect(
      replacement.result,
    ).rejects.toMatchObject({ code: "TTS_CANCELLED" });
    expect(replacement.status).toBe("queued");
    await replacement.cancel();
    await replacementRejected;
    expect(provider.requests).toHaveLength(1);
    await collectAudio(await first.result);
    expect(events.some(({ type }) => type === "speech.cancelled")).toBe(true);
  });

  it("aborts active provider work and cancels abandoned audio streams", async () => {
    let activeSignal: AbortSignal | undefined;
    const blocking: TTSProvider = {
      descriptor: {
        id: "blocking",
        supportsStreaming: true,
        formats: ["mp3"],
      },
      synthesize: (request) => {
        activeSignal = request.signal;
        return new Promise((_, reject) => {
          request.signal.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      },
    };
    const service = new SpeechSynthesisService(new InMemoryEventBus(), {
      providers: [blocking],
      defaultProviderId: "blocking",
    });
    const active = service.synthesize({
      workerId: randomUUID(),
      text: "Cancel this active synthesis",
      voice,
    });
    const rejected = expect(active.result).rejects.toMatchObject({
      code: "TTS_CANCELLED",
    });
    await active.cancel();
    await rejected;
    expect(activeSignal?.aborted).toBe(true);
    expect(active.status).toBe("cancelled");

    const streamingService = new SpeechSynthesisService(
      new InMemoryEventBus(),
      {
        providers: [new RecordingProvider()],
        defaultProviderId: "recording",
      },
    );
    const streaming = streamingService.synthesize({
      workerId: randomUUID(),
      text: "Only consume one audio chunk",
      voice,
    });
    const iterator = (await streaming.result).stream[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toEqual(Uint8Array.from([1, 2]));
    await iterator.return?.();
    expect(streaming.status).toBe("cancelled");
  });

  it("times out a stalled provider with a sanitized terminal event", async () => {
    vi.useFakeTimers();
    try {
      const events: AnyDomainEvent[] = [];
      const bus = new InMemoryEventBus();
      bus.subscribeAll((event) => {
        events.push(event);
      });
      const stalled: TTSProvider = {
        descriptor: {
          id: "stalled",
          supportsStreaming: true,
          formats: ["mp3"],
        },
        synthesize: (request) =>
          new Promise((_, reject) => {
            request.signal.addEventListener(
              "abort",
              () => reject(new DOMException("provider detail", "AbortError")),
              { once: true },
            );
          }),
      };
      const service = new SpeechSynthesisService(bus, {
        providers: [stalled],
        defaultProviderId: "stalled",
        timeoutMs: 1_000,
      });
      const handle = service.synthesize({
        workerId: randomUUID(),
        text: "This provider will stall",
        voice,
      });
      const rejected = expect(handle.result).rejects.toMatchObject({
        code: "TTS_TIMEOUT",
        retryable: true,
      });
      await vi.advanceTimersByTimeAsync(1_001);
      await rejected;
      expect(handle.status).toBe("failed");
      expect(events.at(-1)).toMatchObject({
        type: "speech.failed",
        data: { errorCode: "TTS_TIMEOUT" },
      });
      expect(JSON.stringify(events)).not.toContain("provider detail");
    } finally {
      vi.useRealTimers();
    }
  });

  it("sanitizes provider failures and rejects unsupported formats and invalid input", async () => {
    const provider: TTSProvider = {
      descriptor: { id: "failing", supportsStreaming: false, formats: ["wav"] },
      synthesize: async () => {
        throw new Error("provider-secret-response");
      },
    };
    const service = new SpeechSynthesisService(new InMemoryEventBus(), {
      providers: [provider],
      defaultProviderId: "failing",
    });
    const unsupported = service.synthesize({
      workerId: randomUUID(),
      text: "hello",
      voice,
      format: "mp3",
    });
    await expect(unsupported.result).rejects.toMatchObject({
      code: "TTS_FORMAT_UNSUPPORTED",
    });
    const failed = service.synthesize({
      workerId: randomUUID(),
      text: "hello",
      voice,
      format: "wav",
    });
    let failure: SpeechError | undefined;
    try {
      await failed.result;
    } catch (error) {
      failure = error as SpeechError;
    }
    expect(failure).toMatchObject({
      code: "TTS_PROVIDER_UNAVAILABLE",
      retryable: true,
    });
    expect(failure?.message).not.toContain("provider-secret-response");
    expect(() =>
      service.synthesize({ workerId: "not-a-worker", text: "hello", voice }),
    ).toThrowError(SpeechError);
    expect(() =>
      normalizeVoiceProfile({
        ...voice,
        settings: { ...voice.settings, speed: 9 },
      }),
    ).toThrowError(/numeric/i);
  });

  it("validates HTTP provider boundaries and enforces response limits", async () => {
    expect(
      () =>
        new HttpTTSProvider({
          id: "bad",
          endpoint: "https://user:secret@speech.example.test?token=hidden",
        }),
    ).toThrowError(/endpoint/i);
    expect(
      () =>
        new HttpTTSProvider({
          id: "bad",
          endpoint: "https://speech.example.test",
          authorizationHeader: "token\r\ninjected: yes",
        }),
    ).toThrowError(/authorization/i);
    const limited = new HttpTTSProvider({
      id: "limited",
      endpoint: "https://speech.example.test",
      maxAudioBytes: 1_024,
      formats: ["mp3"],
      fetch: async () =>
        new Response(
          Uint8Array.from({ length: 2_048 }, () => 1),
          {
            headers: {
              "content-type": "audio/mpeg",
              "content-length": "2048",
            },
          },
        ),
    });
    await expect(
      limited.synthesize({
        speechId: randomUUID(),
        text: "oversized",
        voice,
        format: "mp3",
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "TTS_AUDIO_LIMIT" });
  });
});
