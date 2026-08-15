#!/usr/bin/env node

import { writeFile } from "node:fs/promises";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = Buffer.concat(chunks).toString("utf8");
const args = process.argv.slice(2);
const resumeIndex = args.indexOf("resume");
const threadId =
  resumeIndex >= 0 ? args[resumeIndex + 1] : "fixture-codex-thread";

if (process.env.FAKE_CODEX_CAPTURE_PATH) {
  await writeFile(
    process.env.FAKE_CODEX_CAPTURE_PATH,
    JSON.stringify({
      args,
      input,
      apiKeyConfigured: Boolean(process.env.CODEX_API_KEY),
    }),
    "utf8",
  );
}

const events = [
  { type: "thread.started", thread_id: threadId },
  { type: "turn.started" },
  {
    type: "item.started",
    item: {
      id: "fixture-tool",
      type: "command_execution",
      command: "fixture-command",
      aggregated_output: "",
      status: "in_progress",
    },
  },
  {
    type: "item.completed",
    item: {
      id: "fixture-tool",
      type: "command_execution",
      command: "fixture-command",
      aggregated_output: "fixture output",
      exit_code: 0,
      status: "completed",
    },
  },
  {
    type: "item.completed",
    item: {
      id: "fixture-message",
      type: "agent_message",
      text: '{"summary":"fixture completed"}',
    },
  },
  {
    type: "turn.completed",
    usage: {
      input_tokens: 12,
      cached_input_tokens: 2,
      cache_write_input_tokens: 1,
      output_tokens: 4,
      reasoning_output_tokens: 3,
    },
  },
];

for (const event of events) process.stdout.write(`${JSON.stringify(event)}\n`);
