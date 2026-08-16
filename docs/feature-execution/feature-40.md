# Feature 40 — Mounir Research Pipeline

## Status

COMPLETE

## Changed

- Added the provider-independent `@1122/marketing` research package
- Added submitted-evidence collection through a stable collector contract
- Added URL canonicalization and canonical/content duplicate removal
- Added deterministic relevance, recency, confidence, and opportunity scoring
- Added explicit 1122 objective mapping and source-only summaries
- Resolved Mounir's configured content-opportunity target from his domain
- Persisted runs, sources, opportunities, evidence links, and reasoning
- Restricted execution to Digital Marketing workers and their own tasks
- Added immutable completion audit records

## Tests added

- Pipeline normalization, deduplication, scoring, citation, and ordering tests
- Invalid URL, empty evidence, future timestamp, and policy-bound tests
- Real PostgreSQL/API evidence persistence and configured-target test
- Non-marketing worker, cross-worker task, and malformed evidence rejection
- Migration schema validation

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (35 files, 149 tests)
npm run test:integration       PASS (20 files, 73 tests)
npm run build                  PASS (35 workspaces)
npm run test:e2e               PASS (8 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
