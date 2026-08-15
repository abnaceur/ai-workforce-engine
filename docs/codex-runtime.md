# Codex Runtime Adapter

`@1122/codex-adapter` is the first production implementation of `AgentRuntime`. It uses the official server-side `@openai/codex-sdk` and keeps Codex imports out of worker, task, domain, and orchestration business logic.

## Execution model

Starting a task creates a Codex thread. The returned thread ID is the canonical agent run ID and can be persisted and resumed after losing the in-memory SDK object. Continuing a task resumes that exact thread with the task, worker, and runtime-profile identity included in a structured continuation envelope.

The adapter consumes the SDK's streamed JSONL events to capture:

- thread/run ID;
- start and finish timestamps;
- completed, failed, or cancelled status;
- final text or JSON output;
- input, cached-input, cache-write, output, and reasoning token quantities;
- command, file-change, MCP, and web-search tool observations;
- redacted error code, category, and retryability.

It publishes `agent.thinking`, `agent.tool.started`, and `agent.tool.completed` through the internal event bus. Business logic remains independent of the SDK and WebSocket transport.

## Structured context protocol

The adapter never interpolates arbitrary values into an instruction string. It JSON-encodes each section into its own `1122.codex-context.v1` text input, then the SDK frames the inputs for the Codex CLI. The fixed order is:

```text
SYSTEM
TASK
WORKER
DOMAIN
SKILLS
MEMORY
TOOLS
WORKSTATION (optional)
CONSTRAINTS
OUTPUT_CONTRACT
```

`SYSTEM` is owned by the adapter and `TASK` is built from typed request fields; callers cannot replace either. All other required sections must be present exactly once. Values stay JSON-safe, section and total byte limits are enforced, and fields with secret-bearing names are rejected before SDK invocation. If `OUTPUT_CONTRACT` contains a JSON `schema`, it is also passed through the SDK's native structured-output option.

This framing limits structural prompt injection: prompt-like content remains a JSON string inside the declared data section. It does not make untrusted source material intrinsically trustworthy; domain policies, tool permissions, approval gates, and result validation remain required.

## Security defaults

- sandbox is limited to `read-only` or `workspace-write`;
- SDK approval policy is locked to `never` so a provider process cannot create a hidden interactive wait; engine approval gates are implemented separately;
- network and web search default off;
- the complete platform environment is never inherited by the Codex subprocess;
- API credentials are supplied only through SDK configuration and excluded from prompts, output, events, and safe config summaries;
- provider error messages are classified and discarded rather than persisted.

The dedicated isolated workstation in Features 14–16 remains the required production execution boundary. This adapter does not grant host access or bypass tool permissions.

## Testing boundary

Unit tests use an injected event-stream transport to validate adapter behavior deterministically. The integration suite uses the real official SDK package and a controlled local CLI protocol process to verify process spawning, locked arguments, schema-file handoff, JSONL streaming, environment isolation, cancellation wiring, and structured stdin without making the normal test suite depend on a live account.

The SDK behavior follows the official [Codex SDK documentation](https://learn.chatgpt.com/docs/codex-sdk).
