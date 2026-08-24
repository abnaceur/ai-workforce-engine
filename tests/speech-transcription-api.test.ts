import { describe, expect, it, vi } from "vitest";
import { SpeechTranscriptionService } from "../apps/api/src/speech/speech-transcription.js";
import { WebSpeechSynthesisService } from "../apps/api/src/speech/speech-synthesis.js";

describe("web speech transcription boundary", () => {
  it("checks readiness and forwards bounded audio as OpenAI-compatible multipart", async () => {
    const requestFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/models"))
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      const form = init?.body as FormData;
      expect(url).toBe("http://speech.test/v1/audio/transcriptions");
      expect(init?.method).toBe("POST");
      expect(form.get("model")).toBe("whisper-1");
      expect(form.get("language")).toBe("en");
      expect(form.get("file")).toBeInstanceOf(Blob);
      return new Response(JSON.stringify({ text: "Hello from Whisper." }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const service = new SpeechTranscriptionService(
      {
        providerId: "whisper-test",
        endpoint: "http://speech.test/v1/audio/transcriptions",
        timeoutMs: 5_000,
        maxAudioBytes: 1_024,
      },
      requestFetch,
    );

    await expect(service.status()).resolves.toMatchObject({ ready: true });
    await expect(
      service.transcribe({
        audio: new Uint8Array([1, 2, 3]),
        mediaType: "audio/webm",
        language: "en-GB",
      }),
    ).resolves.toEqual({
      text: "Hello from Whisper.",
      providerId: "whisper-test",
    });
  });

  it("rejects oversized recordings before contacting the provider", async () => {
    const requestFetch = vi.fn<typeof fetch>();
    const service = new SpeechTranscriptionService(
      {
        providerId: "whisper-test",
        endpoint: "http://speech.test/v1/audio/transcriptions",
        timeoutMs: 5_000,
        maxAudioBytes: 2,
      },
      requestFetch,
    );

    await expect(
      service.transcribe({
        audio: new Uint8Array([1, 2, 3]),
        mediaType: "audio/webm",
      }),
    ).rejects.toMatchObject({ code: "STT_AUDIO_LIMIT" });
    expect(requestFetch).not.toHaveBeenCalled();
  });
});

describe("web speech synthesis boundary", () => {
  it("checks readiness and returns bounded OpenAI-compatible speech audio", async () => {
    const requestFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/models"))
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      if (url.endsWith("/v1/voices"))
        return new Response(
          JSON.stringify({
            voices: [
              {
                id: "bm_george",
                description: "British male — authoritative",
              },
              { id: "am_michael", description: "American male — clear" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      expect(url).toBe("http://speech.test/v1/audio/speech");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: "tts-1",
        input: "Mounir is speaking.",
        voice: "am_michael",
        response_format: "mp3",
      });
      return new Response(new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    });
    const service = new WebSpeechSynthesisService(
      {
        providerId: "kokoro-test",
        endpoint: "http://speech.test/v1/audio/speech",
        timeoutMs: 5_000,
        maxAudioBytes: 1_024,
        voiceId: "bm_george",
      },
      requestFetch,
    );

    await expect(service.status()).resolves.toMatchObject({
      ready: true,
      voiceId: "bm_george",
      voices: [
        { id: "bm_george", description: "British male — authoritative" },
        { id: "am_michael", description: "American male — clear" },
      ],
    });
    await expect(
      service.synthesize("Mounir is speaking.", "am_michael"),
    ).resolves.toMatchObject({
      contentType: "audio/mpeg",
      providerId: "kokoro-test",
      voiceId: "am_michael",
      audio: new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]),
    });
  });

  it("rejects invalid text before contacting the provider", async () => {
    const requestFetch = vi.fn<typeof fetch>();
    const service = new WebSpeechSynthesisService(
      {
        providerId: "kokoro-test",
        endpoint: "http://speech.test/v1/audio/speech",
        timeoutMs: 5_000,
        maxAudioBytes: 1_024,
        voiceId: "bm_george",
      },
      requestFetch,
    );

    await expect(service.synthesize(" ")).rejects.toMatchObject({
      code: "TTS_TEXT_INVALID",
    });
    expect(requestFetch).not.toHaveBeenCalled();
  });
});
