# Feature 06 — Event Architecture

## Status

COMPLETE

## Changed

- Added the standalone `@1122/events` workspace
- Added typed, immutable, versioned domain-event envelopes
- Added initial worker, task, workstation, agent, speech, and meeting event contracts
- Added a transport-independent `EventBus` interface
- Added an ordered production in-process implementation with unsubscribe and failure isolation
- Persisted `worker.created` atomically with worker creation
- Published exact persisted worker envelopes only after successful transaction commit
- Injected the event bus into worker business logic and the API composition root
- Documented contracts, delivery policy, persistence ordering, and durable-delivery boundary

## Tests added

- Immutable event-envelope creation and input isolation
- Typed routing and idempotent unsubscribe
- Ordered concurrent publication
- Subscriber failure isolation and safe reporting hook
- Exact database ID/sequence equality between persisted and published worker events
- Regression coverage for lifecycle ordering, concurrency, and transaction rollback

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (7 files, 33 tests)
npm run test:integration       PASS (3 files, 12 tests; real PostgreSQL + HTTP)
npm run build                  PASS (11 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
