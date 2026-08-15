# Feature 05 — Worker Lifecycle State Machine

## Status

COMPLETE

## Changed

- Added a pure canonical worker state machine to `@1122/worker-core`
- Added the ordinary provisioning, readiness, idle, work, wait, and meeting graph
- Added global pause, error, and offline transitions plus paused resume
- Routed activate, pause, resume, and delete through canonical transition decisions
- Made each status update and ordered lifecycle-event insert one PostgreSQL transaction
- Added optimistic conditional writes for concurrent transition safety
- Documented the canonical graph, event payload, ordering, and rollback behavior

## Tests added

- Exhaustive validation of all 100 source/target status pairs
- Immutable transition graph and status-event mapping
- Unit event generation for activate, pause, and resume
- Persisted ordered event history through the live API
- Offline event generation during soft delete
- Simultaneous transition conflict with exactly one winning event
- Forced event-insert failure with status-update rollback

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (6 files, 29 tests)
npm run test:integration       PASS (3 files, 12 tests; real PostgreSQL + HTTP)
npm run build                  PASS (10 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
