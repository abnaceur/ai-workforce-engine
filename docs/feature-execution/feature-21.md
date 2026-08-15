# Feature 21 — Human Approval Gates

## Status

COMPLETE

## Changed

- Added the provider-independent `@1122/approvals` package
- Added canonical required, approved, rejected, and expired states
- Added bounded request and authenticated-operator decision contracts
- Added PostgreSQL approval persistence with exact worker/task/run references
- Added atomic task/run pause and resume around approval resolution
- Blocked direct task resume while an approval remains pending
- Added deadline enforcement and late-approval conversion to expiration
- Added row-lock serialization for competing operator decisions
- Added automatic unresolved-request rejection on task failure or cancellation
- Added typed approval plus task waiting/resumed events
- Added a deny-by-default sensitive-tool classification
- Added exact-context, expiring, single-use approval consumption before tool calls
- Added safe denied-execution audit codes for missing, invalid, or replayed approval

## Tests added

- Exhaustive approval state transition matrix
- Request normalization, identity validation, bounded JSON, and sensitive-action policy
- Default sensitive-tool denial despite permission authorization
- Real PostgreSQL request, pending list, task pause, approval, and resume
- Direct resume bypass rejection
- Rejection, explicit expiry validation, and late approval expiration
- Concurrent decision serialization
- Automatic rejection when a waiting task is cancelled
- Exact tool-context approval consumption and replay denial
- Permission, approval, event, and audit integration around real persistence

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (20 files, 91 tests)
npm run test:integration       PASS (10 files, 50 tests; real PostgreSQL approval and tool gate included)
npm run build                  PASS (24 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
