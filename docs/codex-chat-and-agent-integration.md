# Codex chat and connected agent APIs

Every non-task worker-chat question is persisted, passed to Codex with the worker's domain,
skills, bounded memory, and recent conversation, then persisted as an assistant message. The chat
runtime is read-only, has network and web search disabled, exposes no workforce tools, and defaults to the
Instant-class `gpt-5.3-codex-spark` model with low reasoning, its fastest supported effort. Concrete action requests continue to use the
canonical task path instead of being answered as chat.

The workforce Settings page (`/?view=settings`) calls `GET /settings/codex`. It reports whether
Codex chat is enabled, whether the API host has a valid Codex login, the chat model, reasoning
effort, sandbox, and last check time. It never returns credentials or cached authentication data.
The page can start the Codex device-login process, log the host CLI out, and choose a worker-chat
model from the installed CLI's `codex debug models` catalog. Device-login output is bounded and
redacted. The selected model is applied to subsequent Codex runs and persisted in the ignored
`.dev/codex-settings.json` file unless `CODEX_SETTINGS_PATH` overrides that location.

The settings API exposes:

```text
GET  /settings/codex
POST /settings/codex/login
POST /settings/codex/logout
PUT  /settings/codex/model   { "model": "<catalog model id>" }
```

## Setup steps

1. Install the pinned Codex CLI and confirm `codex --version` works on the API host.
2. Open Settings and select **Start Codex login**, or run `codex login`, then
   complete the browser/device flow.
3. Confirm `codex login status` prints a logged-in state.
4. Copy the relevant values from `.env.example` to the ignored
   `.env.development.local`. `CODEX_CHAT_MODEL` supplies the initial model;
   Settings can subsequently persist another model offered by the host CLI.
   Keep `CODEX_CHAT_REASONING_EFFORT=low` for normal conversation latency.
5. Generate one random integration token of at least 32 characters. Put the same value in
   `WORKFORCE_INTEGRATION_TOKEN` for `1122-digital-marketing-agent` and
   `DIGITAL_MARKETING_AGENT_TOKEN` for this engine. Do not commit it.
6. Set `DIGITAL_MARKETING_AGENT_URL` to the marketing API origin. Production must use HTTPS;
   loopback HTTP is accepted only outside production.
7. Start the marketing database, Temporal, marketing API/orchestrator, and this workforce engine.
8. Prepare Mounir with `npm run worker:prepare:mounir`, then open his Tasks tab. The shared task
   catalog appears only for the configured worker slug.
9. Open Settings and verify **Ready**, then ask a question in any worker's Chat tab. The completed
   assistant message should appear with a Speak control.
10. Select one predefined marketing task. The workforce API forwards only its ID, optional bounded
    reference, and idempotency key; the marketing agent maps it to its own Temporal workflow.

## Marketing-agent contract

All routes require `Authorization: Bearer <WORKFORCE_INTEGRATION_TOKEN>`:

```text
GET  /workforce/v1/updates?limit=25
GET  /workforce/v1/tasks
POST /workforce/v1/tasks
```

The task body is `{ "taskId": "daily-research", "idempotencyKey": "..." }`. Optional
`reference` data is accepted only by catalog entries that declare `acceptsReference: true`.
Arbitrary workflow names, commands, prompts, URLs, and credentials are rejected.

The workforce consumes those routes through:

```text
GET  /workers/:workerId/agent/updates
GET  /workers/:workerId/agent/tasks
POST /workers/:workerId/agent/tasks
```

Status-update conversations also include the connected agent's latest bounded update feed in the
Codex context, so Mounir can summarize actual marketing activity rather than a fabricated template.

## Verification

```bash
npm run typecheck
npm run test
npm run test:integration
npm run build
npm run test:e2e

cd ../1122-digital-marketing-agent
pnpm typecheck
pnpm test:unit
```

The integration suite injects a deterministic Codex runtime and verifies HTTP chat persistence.
The existing Codex SDK integration test exercises the real SDK subprocess protocol with a fake CLI.
The browser E2E test verifies completed Codex chat, speech control, and Settings readiness. The
marketing-agent unit suite verifies the exact predefined catalog, bearer-token failure behavior,
and reference bounds.
