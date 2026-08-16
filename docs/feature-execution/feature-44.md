# Feature 44 — Scheduling Engine

## Status

COMPLETE

## Changed

- Added durable PostgreSQL worker schedules and schedule-run leases
- Added five-field cron and IANA timezone validation
- Added DST-aware next-run calculation
- Added enable, disable, update, version conflict, and soft-delete operations
- Added next run, last run, last task, last outcome, and failure state
- Added concurrency-safe due claiming with missed-run coalescing
- Created canonical queued tasks for every claimed occurrence
- Added deterministic task idempotency and expired-lease recovery
- Prevented uncontrolled scheduling loops

## Tests added

- Dubai timezone and DST-transition cron calculations
- Invalid cron, timezone, priority, cyclic JSON, and non-finite JSON rejection
- Real PostgreSQL schedule persistence and migration validation
- Concurrent tick creates exactly one canonical task
- Disable/enable and next-run recalculation
- Version conflict and duplicate schedule-name rejection
- Process-restart recovery after task creation without duplication
- Persisted task-creation failure state

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (39 files, 157 tests)
npm run test:integration       PASS (23 files, 79 tests)
npm run build                  PASS (38 workspaces)
npm run test:e2e               PASS (8 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
