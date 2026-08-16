import {
  ConfigValidationError,
  getSafeConfigSummary,
  loadConfig,
} from "@1122/config";
import { describe, expect, it } from "vitest";

const productionSecret = "production-secret-with-at-least-32-characters";

describe("loadConfig", () => {
  it.each([
    ["development", "debug"],
    ["test", "silent"],
    ["production", "info"],
  ] as const)(
    "loads valid %s configuration",
    (environment, defaultLogLevel) => {
      const config = loadConfig({
        NODE_ENV: environment,
        WORKFORCE_INTERNAL_SECRET:
          environment === "production" ? productionSecret : undefined,
      });

      expect(config.environment).toBe(environment);
      expect(config.server).toEqual({ host: "127.0.0.1", port: 1122 });
      expect(config.logging.level).toBe(defaultLogLevel);
      expect(config.skills).toEqual({ root: "skills" });
      expect(config.runtime).toEqual({ profileIds: ["codex-default"] });
      expect(config.speech.tts).toEqual({
        maxConcurrency: 1,
        timeoutMs: 120_000,
      });
      expect(config.speech.stt).toEqual({
        maxConcurrency: 2,
        timeoutMs: 300_000,
        maxAudioBytes: 104_857_600,
      });
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.server)).toBe(true);
    },
  );

  it("fails when required configuration is missing", () => {
    expect(() => loadConfig({})).toThrow(ConfigValidationError);

    try {
      loadConfig({});
    } catch (error) {
      expect((error as ConfigValidationError).issues).toContainEqual({
        key: "NODE_ENV",
        message: "is required",
      });
    }
  });

  it("reports invalid values together", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "preview",
        WORKFORCE_HOST: " ",
        WORKFORCE_PORT: "70000",
        LOG_LEVEL: "verbose",
        SKILLS_ROOT: " ",
      }),
    ).toThrowError(
      /NODE_ENV.*WORKFORCE_HOST.*WORKFORCE_PORT.*LOG_LEVEL.*SKILLS_ROOT/,
    );
  });

  it("requires a strong internal secret in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrowError(
      /WORKFORCE_INTERNAL_SECRET is required in production/,
    );
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        WORKFORCE_INTERNAL_SECRET: "too-short",
      }),
    ).toThrowError(
      /WORKFORCE_INTERNAL_SECRET must contain at least 32 characters/,
    );
    expect(
      loadConfig({
        NODE_ENV: "production",
        WORKFORCE_INTERNAL_SECRET: productionSecret,
      }).security.internalSecret,
    ).toBe(productionSecret);
  });

  it("never exposes a configured secret in safe diagnostics or validation errors", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      WORKFORCE_INTERNAL_SECRET: productionSecret,
    });
    const summary = getSafeConfigSummary(config);

    expect(summary.security).toEqual({ internalSecretConfigured: true });
    expect(JSON.stringify(summary)).not.toContain(productionSecret);

    const invalidSecret = "recognizable-secret";
    try {
      loadConfig({
        NODE_ENV: "production",
        WORKFORCE_INTERNAL_SECRET: invalidSecret,
      });
    } catch (error) {
      expect(String(error)).not.toContain(invalidSecret);
    }
  });

  it("validates configurable TTS providers and redacts their credentials", () => {
    const ttsSecret = "tts-provider-secret-value";
    const config = loadConfig({
      NODE_ENV: "production",
      WORKFORCE_INTERNAL_SECRET: productionSecret,
      TTS_PROVIDER: "primary-voice",
      TTS_ENDPOINT: "https://speech.example.test/v1/synthesize",
      TTS_API_KEY: ttsSecret,
      TTS_MAX_CONCURRENCY: "4",
      TTS_TIMEOUT_MS: "45000",
    });
    expect(config.speech.tts).toMatchObject({
      providerId: "primary-voice",
      maxConcurrency: 4,
      timeoutMs: 45_000,
    });
    const summary = getSafeConfigSummary(config);
    expect(summary.speech.tts).toEqual({
      providerId: "primary-voice",
      endpointConfigured: true,
      apiKeyConfigured: true,
      maxConcurrency: 4,
      timeoutMs: 45_000,
    });
    expect(JSON.stringify(summary)).not.toContain(ttsSecret);
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        WORKFORCE_INTERNAL_SECRET: productionSecret,
        TTS_PROVIDER: "voice",
        TTS_ENDPOINT: "http://speech:8080",
      }),
    ).toThrowError(/TTS_ENDPOINT.*HTTPS.*TTS_API_KEY/s);
  });

  it("validates configurable STT providers and redacts their credentials", () => {
    const sttSecret = "stt-provider-secret-value";
    const config = loadConfig({
      NODE_ENV: "production",
      WORKFORCE_INTERNAL_SECRET: productionSecret,
      STT_PROVIDER: "primary-transcriber",
      STT_ENDPOINT: "https://speech.example.test/v1/transcribe",
      STT_API_KEY: sttSecret,
      STT_MAX_CONCURRENCY: "3",
      STT_TIMEOUT_MS: "240000",
      STT_MAX_AUDIO_BYTES: "52428800",
    });
    expect(config.speech.stt).toMatchObject({
      providerId: "primary-transcriber",
      maxConcurrency: 3,
      timeoutMs: 240_000,
      maxAudioBytes: 52_428_800,
    });
    const summary = getSafeConfigSummary(config);
    expect(summary.speech.stt).toEqual({
      providerId: "primary-transcriber",
      endpointConfigured: true,
      apiKeyConfigured: true,
      maxConcurrency: 3,
      timeoutMs: 240_000,
      maxAudioBytes: 52_428_800,
    });
    expect(JSON.stringify(summary)).not.toContain(sttSecret);
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        WORKFORCE_INTERNAL_SECRET: productionSecret,
        STT_PROVIDER: "transcriber",
        STT_ENDPOINT: "http://speech:8080",
      }),
    ).toThrowError(/STT_ENDPOINT.*HTTPS.*STT_API_KEY/s);
  });

  it("parses explicit non-secret values", () => {
    expect(
      loadConfig({
        NODE_ENV: "development",
        WORKFORCE_HOST: "0.0.0.0",
        WORKFORCE_PORT: "3000",
        LOG_LEVEL: "warn",
        SKILLS_ROOT: "/srv/workforce/skills",
        CODEX_RUNTIME_PROFILES: "codex-default,research-v2",
      }),
    ).toMatchObject({
      server: { host: "0.0.0.0", port: 3000 },
      logging: { level: "warn" },
      skills: { root: "/srv/workforce/skills" },
      runtime: { profileIds: ["codex-default", "research-v2"] },
    });
  });

  it("rejects invalid or duplicate runtime profile IDs", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "test",
        CODEX_RUNTIME_PROFILES: "codex-default,../host,codex-default",
      }),
    ).toThrowError(/CODEX_RUNTIME_PROFILES/);
  });
});
