# Feature 11 — Permission System

## Status

COMPLETE

## Changed

- Added the independent `@1122/auth` workspace
- Added persisted platform, domain, worker, and task allow/deny policies
- Added exact worker-tool assignment permission enforcement
- Added a pure deterministic deny-by-default authorization lattice
- Required platform and principal authority for every declared tool permission
- Made explicit denies override allows at every scope
- Prevented task/tool scopes from escalating missing principal authority
- Validated active worker/task execution context and task ownership
- Rejected missing and ambiguous tool assignments
- Integrated authorization before tool events and adapter invocation
- Added redacted denial codes to immutable audit records
- Aligned persisted namespaced tool identifiers with runtime contracts

## Tests added

- Missing platform, principal, declaration, and assignment rejection
- Explicit deny precedence at every policy scope
- Task-scope privilege-escalation rejection
- Multi-permission all-or-nothing evaluation
- Denied adapter non-invocation and absence of started events
- Real PostgreSQL policy, assignment, worker, task, and tool checks
- Real task deny override and task-allow escalation attempts
- Denied execution audit persistence and redaction

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (12 files, 54 tests)
npm run test:integration       PASS (3 files, 19 tests; PostgreSQL + HTTP + WebSocket)
npm run build                  PASS (15 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
