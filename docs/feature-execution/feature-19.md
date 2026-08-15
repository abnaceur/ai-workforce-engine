# Feature 19 — Task Queue

## Status

COMPLETE

## Changed

- Added the `@1122/task-queue` Redis/BullMQ delivery package
- Added validated, redacted Redis and bounded worker policy configuration
- Added durable task enqueueing with task-scoped idempotency
- Added canonical priority mapping and per-process concurrency controls
- Added exponential backoff and bounded delivery attempts
- Added cooperative execution timeouts and active cancellation through `AbortSignal`
- Added immediate cancellation for queued jobs
- Added explicit, inspectable dead-letter records with sanitized error codes
- Added manual dead-letter retry with reset queue attempt counters
- Added bounded terminal-state waiting that remains correct across Redis reconnects
- Added forced-shutdown cleanup and BullMQ stalled-lock recovery
- Added contained queue telemetry and worker error reporting

## Tests added

- Valid and invalid queue configuration, including secret redaction
- Idempotent enqueue and real Redis AOF stop/start recovery
- Exponential retry, terminal dead-lettering, error sanitization, and manual retry
- Priority ordering and concurrency enforcement
- Cooperative timeout and dead-letter creation
- Waiting and active cancellation without retry or dead-lettering
- Locked task recovery after an execution worker crashes

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (19 files, 85 tests)
npm run test:integration       PASS (9 files, 44 tests; real Redis restart and crash recovery included)
npm run build                  PASS (23 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
