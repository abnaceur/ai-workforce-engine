# Feature 17 — Worker Filesystem Workspace

## Status

COMPLETE

## Changed

- Added immutable standard and media-enabled workspace layouts to workstation profiles
- Added a dedicated Mounir digital-marketing workstation profile
- Propagated layout identity through recoverable Docker labels and container environment
- Materialized inbox, current, output, and archive directories on persistent volume startup
- Added media/incoming and media/processed for Mounir's profile
- Extended workstation health checks to validate the configured layout
- Added `@1122/workspace` for path validation, file provenance, persistence, and integrity checks
- Added the `workspace_files` migration with worker/task ownership constraints and active-path uniqueness
- Recorded creator, task, timestamp, source, MIME type, size, SHA-256 digest, and extensible metadata
- Denied cross-worker and out-of-layout file access
- Added provisional metadata compensation after a physical write failure
- Added size and digest validation when registered files are read

## Tests added

- Standard versus Mounir media profile layout validation
- Invalid and incomplete layout rejection
- Real image creation of canonical directories on a persistent Docker volume
- Real manager propagation and creation of media-enabled directories
- Path traversal and unconfigured-directory rejection
- Cross-worker workstation access denial
- Complete provenance and checksum generation
- Failed-write metadata compensation
- Corrupted physical-file detection
- Real PostgreSQL migration, CRUD, path uniqueness, and soft-delete replacement
- Real PostgreSQL composite worker/task ownership enforcement

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (17 files, 80 tests)
npm run test:integration       PASS (7 files, 33 tests; PostgreSQL + HTTP + WebSocket + Codex SDK + real Docker layouts/security)
npm run build                  PASS (20 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
