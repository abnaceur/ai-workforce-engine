# Feature 08 — Domain Management

## Status

COMPLETE

## Changed

- Added renderer-independent domain contracts and service boundaries
- Added validated domain create, list, retrieve, update, delete, and version-history endpoints
- Added immutable PostgreSQL domain snapshots and transactional version increments
- Added optimistic version checks to prevent lost updates
- Added active-slug uniqueness and retained soft-delete behavior
- Prevented deletion of domains assigned to active workers
- Prevented worker creation or reassignment to an inactive domain
- Updated the system seed to install an idempotent version-1 snapshot
- Documented domain contracts, API behavior, versioning, and deletion safety

## Tests added

- Domain service CRUD, history, deletion, and missing-domain behavior
- Migration and seed creation of immutable version records in real PostgreSQL
- HTTP domain CRUD and validation
- Preservation and ordering of historical snapshots
- Duplicate slug and stale-version conflict handling
- Assigned-domain deletion rejection
- Worker create/update rejection for inactive domains

## Validation

```text
npm run lint             PASS
npm run typecheck        PASS
npm run test             PASS (8 files, 37 tests)
npm run test:integration PASS (3 files, 15 tests; PostgreSQL + HTTP + WebSocket)
npm run build            PASS
npm run test:e2e         PASS
npm run verify           PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
