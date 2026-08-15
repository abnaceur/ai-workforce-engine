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

  it("parses explicit non-secret values", () => {
    expect(
      loadConfig({
        NODE_ENV: "development",
        WORKFORCE_HOST: "0.0.0.0",
        WORKFORCE_PORT: "3000",
        LOG_LEVEL: "warn",
        SKILLS_ROOT: "/srv/workforce/skills",
      }),
    ).toMatchObject({
      server: { host: "0.0.0.0", port: 3000 },
      logging: { level: "warn" },
      skills: { root: "/srv/workforce/skills" },
    });
  });
});
