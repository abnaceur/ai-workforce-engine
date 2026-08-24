import { describe, expect, it } from "vitest";
import {
  CodexSettingsService,
  createCodexChatConfiguration,
  sanitizeCodexLoginOutput,
} from "../apps/api/src/codex/codex-chat.js";

const modelCatalog = JSON.stringify({
  models: [
    {
      slug: "gpt-5.6-sol",
      display_name: "GPT-5.6-Sol",
      description: "Latest frontier agentic coding model.",
      default_reasoning_level: "low",
      supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }],
      visibility: "list",
    },
    {
      slug: "gpt-5.3-codex-spark",
      display_name: "GPT-5.3-Codex-Spark",
      description: "Ultra-fast coding model.",
      default_reasoning_level: "high",
      supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }],
      visibility: "list",
    },
  ],
});

const catalogOptions = {
  catalogRunner: async () => modelCatalog,
} as const;

describe("Codex worker chat configuration", () => {
  it("removes terminal formatting from device-login output", () => {
    const escape = String.fromCharCode(27);
    const output = [
      `Welcome to Codex [v${escape}[90m0.148.0${escape}[0m]`,
      `${escape}[90mOpenAI's command-line coding agent${escape}[0m`,
      "",
      `   ${escape}[94mhttps://auth.openai.com/codex/device${escape}[0m`,
      `   ${escape}[94m2191-KKSHQ${escape}[0m`,
    ].join("\r\n");

    expect(sanitizeCodexLoginOutput(output)).toBe(
      [
        "Welcome to Codex [v0.148.0]",
        "OpenAI's command-line coding agent",
        "",
        "   https://auth.openai.com/codex/device",
        "   2191-KKSHQ",
      ].join("\n"),
    );
  });

  it("uses the Spark model's fastest supported reasoning and a read-only runtime", async () => {
    const configuration = createCodexChatConfiguration({
      NODE_ENV: "development",
      CODEX_RUNTIME_PROFILES: "codex-default",
    });
    expect(configuration).toMatchObject({
      enabled: true,
      model: "gpt-5.3-codex-spark",
      reasoningEffort: "low",
      timeoutMs: 120_000,
      runtime: {
        sandboxMode: "read-only",
        approvalPolicy: "never",
        networkAccessEnabled: false,
        webSearchMode: "disabled",
        authMode: "host",
      },
    });
    const settings = new CodexSettingsService(
      configuration,
      "codex",
      async () => "Logged in using ChatGPT",
      30_000,
      catalogOptions,
    );
    await expect(settings.status()).resolves.toMatchObject({
      ready: true,
      loggedIn: true,
      authMethod: "chatgpt",
      model: "gpt-5.3-codex-spark",
      login: { running: false, output: "" },
    });
  });

  it("rejects unsupported minimal reasoning for the Spark model", () => {
    expect(() =>
      createCodexChatConfiguration({
        NODE_ENV: "development",
        CODEX_RUNTIME_PROFILES: "codex-default",
        CODEX_CHAT_MODEL: "gpt-5.3-codex-spark",
        CODEX_CHAT_REASONING_EFFORT: "minimal",
      }),
    ).toThrow(/does not support minimal reasoning/u);
  });

  it("caches the Codex authentication check between conversation turns", async () => {
    let checks = 0;
    const settings = new CodexSettingsService(
      createCodexChatConfiguration({
        NODE_ENV: "development",
        CODEX_RUNTIME_PROFILES: "codex-default",
      }),
      "codex",
      async () => {
        checks += 1;
        return "Logged in using ChatGPT";
      },
      30_000,
      catalogOptions,
    );

    await Promise.all([settings.status(), settings.status()]);
    await settings.status();
    expect(checks).toBe(1);
  });

  it("logs out through the CLI and refreshes authentication status", async () => {
    let loggedIn = true;
    let logouts = 0;
    const settings = new CodexSettingsService(
      createCodexChatConfiguration({
        NODE_ENV: "development",
        CODEX_RUNTIME_PROFILES: "codex-default",
      }),
      "codex",
      async () => (loggedIn ? "Logged in using ChatGPT" : "Not logged in"),
      30_000,
      {
        ...catalogOptions,
        logoutRunner: async () => {
          logouts += 1;
          loggedIn = false;
        },
      },
    );

    await expect(settings.logout()).resolves.toMatchObject({
      loggedIn: false,
      ready: false,
    });
    expect(logouts).toBe(1);
  });

  it("persists and applies a model from the installed CLI catalog", async () => {
    let saved = "";
    let applied = "";
    const settings = new CodexSettingsService(
      createCodexChatConfiguration({
        NODE_ENV: "development",
        CODEX_RUNTIME_PROFILES: "codex-default",
      }),
      "codex",
      async () => "Logged in using ChatGPT",
      30_000,
      {
        ...catalogOptions,
        modelStore: {
          read: () => undefined,
          write: (model) => {
            saved = model;
          },
        },
        modelSelector: (model) => {
          applied = model;
        },
      },
    );

    await expect(settings.selectModel("gpt-5.6-sol")).resolves.toMatchObject({
      model: "gpt-5.6-sol",
      runtime: { model: "gpt-5.6-sol" },
    });
    expect(saved).toBe("gpt-5.6-sol");
    expect(applied).toBe("gpt-5.6-sol");
    await expect(settings.selectModel("made-up-model")).rejects.toMatchObject({
      code: "CODEX_MODEL_UNAVAILABLE",
    });
  });

  it("keeps live Codex disabled by default in tests", () => {
    expect(
      createCodexChatConfiguration({
        NODE_ENV: "test",
        CODEX_RUNTIME_PROFILES: "codex-default",
      }).enabled,
    ).toBe(false);
  });
});
