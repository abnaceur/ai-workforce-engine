# Feature 18 — Task Engine

## Status

COMPLETE

## Changed

- Added transport-neutral task and task-run contracts in `@1122/task-protocol`
- Added the canonical task and task-run state machines in `@1122/task-core`
- Implemented create/queue, claim, run, wait, resume, complete, fail, cancel, and retry
- Added bounded runtime validation for task input, context, output, errors, identity, priority, and idempotency
- Rejected non-finite numbers, cycles, non-JSON objects, and oversized JSON payloads
- Added transactional PostgreSQL task and run persistence
- Added worker-scoped idempotency keys and same-worker parent validation
- Added numbered immutable attempt history and one-active-run database enforcement
- Added row-lock serialization for concurrent claims and transitions
- Added structured run errors, JSON output, and start/finish/update timestamps
- Added persisted and published claimed, waiting, resumed, cancelled, and retried events
- Added worker/task/run event correlation

## Tests added

- Exhaustive valid and invalid task transition matrix
- Exhaustive valid and invalid task-run transition matrix
- Input normalization and validation failures
- Real PostgreSQL create, queue, get, and ordered list
- Worker-scoped idempotency and cross-worker parent rejection
- Claim, run, wait, resume, and complete lifecycle
- Failure before runtime start
- Retry with preserved first attempt and incremented second attempt
- Queued and active cancellation
- Mismatched run rejection
- Persisted event order and run correlation
- Concurrent claim serialization with exactly one active attempt

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (18 files, 83 tests)
npm run test:integration       PASS (8 files, 38 tests; PostgreSQL + HTTP + WebSocket + Codex SDK + real Docker)
npm run build                  PASS (22 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
