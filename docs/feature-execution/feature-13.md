# Feature 13 — Codex Runtime Adapter

## Status

COMPLETE

## Changed

- Added the independent `@1122/codex-adapter` workspace
- Integrated the official `@openai/codex-sdk` behind a provider transport boundary
- Added typed, fail-fast Codex configuration and safe startup summaries
- Added explicit model/profile, sandbox, network, web-search, auth, endpoint, and context-size controls
- Locked interactive SDK approvals off so engine approval gates remain authoritative
- Added a subprocess environment allowlist to prevent platform-secret inheritance
- Added canonical JSON context envelopes for system, task, worker, domain, skills, memory, tools, optional workstation, constraints, and output contract
- Added reserved-section, duplicate, missing-section, secret-field, runtime-profile, and size validation
- Forwarded JSON output schemas through the SDK's native structured-output contract
- Added real Codex thread start/resume behavior and abort-driven cancellation
- Captured run identity, timing, output, usage, tool calls, failures, and status
- Published agent thinking and tool lifecycle events through the internal event bus
- Added provider-neutral tool-call observations to `AgentRun`
- Classified failures without persisting raw provider messages or credentials

## Tests added

- Valid/invalid production provider configuration and unsafe endpoint rejection
- Safe config summary and child-process environment isolation
- Canonical structured context order and task identity
- Prompt-like data containment inside JSON sections
- Missing, duplicate, reserved, secret-bearing, oversized, and unknown-profile rejection
- Output-schema forwarding
- Run ID, timestamps, JSON/text output, usage, and tool-call mapping
- Agent thinking/tool event publication
- Thread continuation/resume
- Provider failure classification and error redaction
- Active cancellation and unknown-run rejection
- Official SDK process-boundary integration using a controlled JSONL CLI fixture

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (14 files, 68 tests)
npm run test:integration       PASS (4 files, 20 tests; PostgreSQL + HTTP + WebSocket + official Codex SDK process boundary)
npm run build                  PASS (17 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
controlled Codex live smoke    PASS (authenticated host session, read-only sandbox, structured output, no tools)
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
