# Feature 16 — Workstation Security

## Status

COMPLETE

## Changed

- Added an immutable, typed default workstation security policy
- Added validated per-workstation workspace byte limits
- Enforced read-only image roots and explicit UID/GID 1122 execution
- Dropped every Linux capability and enabled no-new-privileges
- Retained Docker default seccomp and AppArmor confinement
- Disabled workstation networking and isolated IPC namespaces
- Added bounded nosuid/nodev tmpfs mounts and bounded shared memory
- Preserved unique worker containers and named workspace volumes
- Added manager-side aggregate quota checks before exec and file writes
- Added a per-file fsize ulimit and an independent container-side aggregate quota monitor
- Made the quota monitor tolerant of temporary PID pressure
- Documented the isolation boundary and portable named-volume quota strategy

## Tests added

- Real Docker host configuration and kernel status inspection
- Non-root identity and zero effective capability validation
- Read-only root filesystem and writable workspace validation
- Docker socket, host path, and platform secret exclusion
- External network denial and loopback-only interface validation
- Cross-worker container and workspace volume separation
- Cross-worker file access denial
- Kernel PID cgroup limit validation
- CPU, RAM, PID, tmpfs, shared-memory, and fsize limit inspection
- Manager-side oversized file rejection
- Container-side oversized write rejection

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (16 files, 74 tests)
npm run test:integration       PASS (7 files, 31 tests; PostgreSQL + HTTP + WebSocket + Codex SDK + real Docker isolation)
npm run build                  PASS (19 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
