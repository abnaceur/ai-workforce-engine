# Feature 10 — Tool Registry

## Status

COMPLETE

## Changed

- Added the independent `@1122/tools` workspace
- Added provider-neutral tool, context, result, descriptor, and audit contracts
- Added validated unique registration with immutable permission snapshots
- Added sorted metadata listing without executable-function exposure
- Added correlated `agent.tool.started` and `agent.tool.completed` events
- Added success, failure, abort, malformed result, and unknown-tool handling
- Added immutable PostgreSQL audit writes for every execution attempt
- Redacted inputs, outputs, returned metadata, credentials, and exception messages from audit data
- Added fail-closed behavior when audit persistence is unavailable
- Documented the boundary between declared permissions and Feature 11 enforcement

## Tests added

- Registry validation, uniqueness, sorting, and immutable metadata
- Successful execution result, start/completion events, and audit correlation
- Failure and unknown-tool audit outcomes
- Cancellation before adapter invocation
- Audit-store failure behavior
- Secret/input/error-message redaction
- Real PostgreSQL success and failure audit persistence

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (11 files, 46 tests)
npm run test:integration       PASS (3 files, 19 tests; PostgreSQL + HTTP + WebSocket)
npm run build                  PASS (14 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
