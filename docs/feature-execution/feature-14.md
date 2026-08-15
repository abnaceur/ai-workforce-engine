# Feature 14 — Dedicated Worker Workstation

## Status

COMPLETE

## Changed

- Added the digest-pinned `1122/worker-workstation:0.1.0` Docker image
- Added Bash/Linux filesystem utilities, Node.js/npm, Git, Chromium, FFmpeg, Codex CLI, and `tini`
- Added the fixed non-root `worker` identity at UID/GID 1122
- Added `/home/worker` and the persistent `/workspace` volume contract
- Added strict `0700` ownership for the worker home and workspace
- Added a fail-fast entrypoint and executable/image health checks
- Added OCI version, source, description, and workstation-contract labels
- Added the independent `@1122/workstation-client` package
- Added immutable image/profile constants and capability declarations
- Added versioned-image, profile-ID, capability, and approved-tool validation
- Rejected mutable `:latest` images and duplicate or malformed declarations
- Kept image capability declarations separate from engine permission grants
- Kept Docker access out of the API; manager operations remain Feature 15

## Tests added

- Default typed image/profile contract and immutability
- Least-capability digest-pinned profile construction
- Mutable image, invalid ID, duplicate capability, duplicate tool, and malformed tool rejection
- Real Dockerfile build through BuildKit
- Image label, user, environment, working-directory, and volume inspection
- Runtime UID/GID, home, and workspace validation
- Bash, Node.js/npm, Git, Chromium, FFmpeg, and Codex version checks
- Image-root write rejection and Docker-socket absence
- Real named-volume ownership and persistence across container replacement
- Container health-check validation

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (15 files, 71 tests)
npm run test:integration       PASS (5 files, 24 tests; PostgreSQL + HTTP + WebSocket + Codex SDK + real workstation image)
npm run build                  PASS (18 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
