# Feature 15 — Workstation Manager

## Status

COMPLETE

## Changed

- Added the dedicated `@1122/workstation-manager` service
- Kept Docker execution out of the main API and client package
- Added authenticated create, start, stop, restart, destroy, status, and health endpoints
- Added bounded non-root exec, file read/write, and log endpoints
- Extended `@1122/workstation-client` with transport-neutral contracts and an authenticated HTTP client
- Added HTTPS/loopback endpoint validation and redacted typed client errors
- Added timing-safe internal-token authentication and strict DTO validation
- Added configured-profile-only image resolution
- Added validated CPU, memory, and PID limits during container creation
- Added managed container/volume labels and process-restart recovery from Docker state
- Added duplicate identity collision rejection
- Added health readiness polling and useful failure classifications
- Added argument-array execution, workspace cwd boundaries, timeout wrapping, and output caps
- Rejected secret-bearing exec environment variables
- Added base64 file transfer with size, path, ownership, and symlink-escape controls
- Added bounded timestamped log retrieval
- Added persistent volume retention across restart and deletion on default destroy
- Added Docker CLI spawn/output/timeout failure containment

## Tests added

- HTTP token header placement, endpoint safety, and error redaction
- Dedicated service startup configuration validation
- Real image build and manager HTTP service startup
- Real provision/create and duplicate rejection
- CPU, memory, and PID limit inspection
- Start, health, stop, restart, and destroy
- Non-root argument-array execution, cwd, environment, and timeout behavior
- Secret environment and path traversal rejection
- File write/read, persistence, ownership, and symlink escape rejection
- Bounded log read
- Injected container crash and recovery by a fresh manager instance
- Container and workspace volume destruction
- Unauthorized HTTP request rejection before Docker access
- Invalid resource rejection without provisioning

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (16 files, 74 tests)
npm run test:integration       PASS (6 files, 27 tests; PostgreSQL + HTTP + WebSocket + Codex SDK + workstation image/manager)
npm run build                  PASS (19 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
