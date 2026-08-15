# Feature 04 — Worker API

## Status

COMPLETE

## Changed

- Added the independent `@1122/worker-protocol` worker contract
- Added the transport-independent `@1122/worker-core` service and PostgreSQL repository
- Added the NestJS `@1122/api` application and production bootstrap
- Implemented create, retrieve, list, update, soft delete, activate, pause, and resume endpoints
- Added strict allowlisted HTTP validation and stable error responses
- Added atomic lifecycle writes and structured request completion logs
- Documented worker separation, API behavior, lifecycle semantics, and startup

## Tests added

- Worker service CRUD, missing-worker behavior, lifecycle actions, and invalid transitions
- Real HTTP API and PostgreSQL create/retrieve/list/update/delete flow
- Activate/pause/resume flow
- Invalid payload, unknown field, malformed avatar reference, and invalid domain
- Duplicate worker, illegal action, empty patch, and missing worker behavior
- Request correlation response header

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (5 files, 27 tests)
npm run test:integration       PASS (3 files, 10 tests; real PostgreSQL + HTTP)
npm run build                  PASS (10 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
