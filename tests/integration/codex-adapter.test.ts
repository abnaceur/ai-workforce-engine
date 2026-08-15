import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CodexAgentRuntime,
  CodexSdkClient,
  loadCodexAdapterConfig,
} from "@1122/codex-adapter";
import { afterEach, describe, expect, it } from "vitest";

const fixture = fileURLToPath(
  new URL("../fixtures/fake-codex-cli.mjs", import.meta.url),
);
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

function context() {
  return [
    { name: "WORKER", content: { name: "Mounir" } },
    { name: "DOMAIN", content: { name: "Digital Marketing" } },
    { name: "SKILLS", content: [] },
    { name: "MEMORY", content: [] },
    { name: "TOOLS", content: [{ name: "shell.execute" }] },
    { name: "CONSTRAINTS", content: ["Use approved tools only"] },
    {
      name: "OUTPUT CONTRACT",
      content: {
        schema: {
          type: "object",
          properties: { summary: { type: "string" } },
          required: ["summary"],
          additionalProperties: false,
        },
      },
    },
  ] as const;
}

describe("Codex SDK process boundary", () => {
  it("spawns the official SDK transport with locked options and structured stdin", async () => {
    const directory = await mkdtemp(join(tmpdir(), "1122-codex-integration-"));
    temporaryDirectories.push(directory);
    const capturePath = join(directory, "capture.json");
    const config = loadCodexAdapterConfig(
      {
        NODE_ENV: "test",
        CODEX_MODEL: "codex-integration-model",
        CODEX_AUTH_MODE: "api-key",
        CODEX_API_KEY: "integration-api-key",
        CODEX_RUNTIME_PROFILES: "codex-default",
        CODEX_SANDBOX_MODE: "read-only",
        CODEX_NETWORK_ACCESS: "false",
        CODEX_WEB_SEARCH_MODE: "disabled",
      },
      resolve("."),
    );
    const client = new CodexSdkClient(config, {
      codexPathOverride: fixture,
      environment: {
        PATH: process.env.PATH ?? "",
        FAKE_CODEX_CAPTURE_PATH: capturePath,
      },
    });
    const runtime = new CodexAgentRuntime({ config, client });

    const run = await runtime.startTask({
      task: {
        taskId: "integration-task",
        workerId: "worker-mounir",
        title: "SDK boundary",
        objective: "Validate the real SDK process protocol",
      },
      runtimeProfileId: "codex-default",
      context: context(),
      signal: new AbortController().signal,
    });

    expect(run).toMatchObject({
      id: "fixture-codex-thread",
      status: "completed",
      output: { summary: "fixture completed" },
      toolCalls: [
        {
          id: "fixture-tool",
          name: "shell.execute",
          status: "completed",
        },
      ],
      usage: { quantities: { input_tokens: 12, output_tokens: 4 } },
    });
    const capture = JSON.parse(await readFile(capturePath, "utf8")) as {
      args: string[];
      input: string;
      apiKeyConfigured: boolean;
    };
    expect(capture.args).toEqual(
      expect.arrayContaining([
        "exec",
        "--experimental-json",
        "--model",
        "codex-integration-model",
        "--sandbox",
        "read-only",
        "--output-schema",
      ]),
    );
    expect(capture.args.join(" ")).toContain('approval_policy="never"');
    expect(capture.args.join(" ")).toContain(
      "sandbox_workspace_write.network_access=false",
    );
    expect(capture.apiKeyConfigured).toBe(true);
    expect(capture.input).toContain('"section":"SYSTEM"');
    expect(capture.input).toContain('"section":"OUTPUT_CONTRACT"');
    expect(capture.input).not.toContain("integration-api-key");
  });
});
