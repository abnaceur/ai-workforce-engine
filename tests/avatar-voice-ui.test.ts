import { describe, expect, it, vi } from "vitest";
import {
  prepareOnDeviceRecognition,
  preferredSpeechVoice,
  recognitionErrorMessage,
  speechChunks,
} from "../apps/web/src/voice.js";
import type {
  BrowserSpeechRecognition,
  BrowserSpeechRecognitionOptions,
} from "../apps/web/src/voice.js";

function voice(
  name: string,
  lang: string,
  options: { readonly local?: boolean; readonly default?: boolean } = {},
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    voiceURI: `${name}:${lang}`,
    localService: options.local ?? true,
    default: options.default ?? false,
  };
}

describe("avatar voice UI", () => {
  it("installs and selects the on-device English language pack", async () => {
    const available = vi.fn(
      async (_options: BrowserSpeechRecognitionOptions) =>
        "downloadable" as const,
    );
    const install = vi.fn(
      async (_options: BrowserSpeechRecognitionOptions) => true,
    );
    class LocalRecognition {
      static available = available;
      static install = install;
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      processLocally = false;
      onstart = null;
      onresult = null;
      onerror = null;
      onend = null;
      start() {}
      stop() {}
      abort() {}
    }

    await expect(
      prepareOnDeviceRecognition(LocalRecognition, "en-GB"),
    ).resolves.toBe("en-US");
    expect(available).toHaveBeenCalledWith({
      langs: ["en-US"],
      processLocally: true,
    });
    expect(install).toHaveBeenCalledWith({
      langs: ["en-US"],
      processLocally: true,
    });
    expect(new LocalRecognition()).toSatisfy(
      (recognition: BrowserSpeechRecognition) =>
        recognition.processLocally === false,
    );
  });

  it("leaves preparation when the browser capability check never settles", async () => {
    class HangingRecognition {
      static available = () => new Promise<"available">(() => {});
      static install = async () => true;
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onstart = null;
      onresult = null;
      onerror = null;
      onend = null;
      start() {}
      stop() {}
      abort() {}
    }

    await expect(
      prepareOnDeviceRecognition(HangingRecognition, "en-US", 10),
    ).resolves.toBeUndefined();
  });

  it("chunks long speech at natural boundaries for stable playback", () => {
    const text =
      "This is the first complete sentence. " +
      "This second sentence contains several clauses, with a useful pause, and enough words to require stable chunking without losing content.";
    const chunks = speechChunks(text, 80);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.length <= 80)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/gu, " ")).toBe(text);
  });

  it("prefers an English natural neural voice over a generic default", () => {
    const selected = preferredSpeechVoice([
      voice("Generic English", "en-US", { default: true }),
      voice("Microsoft Ryan Online (Natural)", "en-GB", { local: false }),
      voice("Generic French", "fr-FR"),
    ]);
    expect(selected?.name).toBe("Microsoft Ryan Online (Natural)");
  });

  it("selects an Arabic browser voice for an Arabic worker", () => {
    const selected = preferredSpeechVoice(
      [
        voice("Generic English", "en-US", { default: true }),
        voice("Arabic UAE", "ar-AE"),
      ],
      "ar-AE",
    );
    expect(selected?.name).toBe("Arabic UAE");
  });

  it("returns actionable microphone errors", () => {
    expect(recognitionErrorMessage("not-allowed")).toMatch(/allow microphone/i);
    expect(recognitionErrorMessage("audio-capture")).toMatch(/microphone/i);
    expect(recognitionErrorMessage("network")).toMatch(/on-device/i);
  });
});
