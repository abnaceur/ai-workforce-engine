# Feature 20 — Task Planning

## Status

COMPLETE

## Changed

- Added transport-neutral task-plan and ordered step contracts
- Added canonical plan and step state machines
- Added bounded validation for plan summaries, steps, outputs, and failures
- Added PostgreSQL plan and step persistence tied to exact task runs
- Added sequential step start, complete, and fail operations
- Added computed, persisted progress and operator-facing progress events
- Added plan-completion enforcement for planned tasks
- Added task failure and cancellation propagation to unfinished plans
- Preserved independent plan history for every retry attempt
- Added row-lock serialization and one-in-progress-step database enforcement
- Added cross-task/run reference protection and duplicate-plan rejection

## Tests added

- Exhaustive valid and invalid plan/step transition matrices
- Plan normalization, cardinality, step validation, and invalid JSON rejection
- Real PostgreSQL plan creation, ordered progress, retrieval, and completion
- Task completion rejection while a declared plan remains unfinished
- Cross-task/run attachment rejection
- Duplicate plan rejection for one run
- Failed-step history, unstarted-step cancellation, and retry-plan independence
- Task cancellation propagation into active plans
- Concurrent step-start serialization
- Persisted and published plan/progress event ordering and correlation

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (19 files, 87 tests)
npm run test:integration       PASS (9 files, 47 tests; real PostgreSQL planning lifecycle included)
npm run build                  PASS (23 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
