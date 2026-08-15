# Feature 26 — Avatar Asset Registry

## Status

COMPLETE

## Changed

- Added the backend `@1122/avatar-registry` package
- Separated persistent catalog metadata from browser HTTP asset loading
- Added logical avatar identities and immutable version rows
- Stored model, license, capabilities, animations, face/viseme flags, manifest, and hash
- Added canonical manifest hashing and numeric version comparison
- Added idempotent exact registration and monotonic version enforcement
- Serialized concurrent registration per avatar ID
- Added current, exact-version, version-history, and multi-avatar queries
- Seeded Mounir through the generic registry contract
- Added active-avatar checks and a PostgreSQL worker foreign key
- Proved worker/avatar separation with a second reference avatar

## Tests added

- Manifest ID, version, source, license, path, capability, and animation validation
- Stable hashes and numeric version ordering
- Real PostgreSQL Mounir seed and idempotency
- Multiple independent avatar identities
- Exact registration idempotency and same-version mutation rejection
- Version rollback rejection and ordered history
- Concurrent identical registration
- Exact historical and current retrieval
- Valid worker references to two different avatars
- Missing avatar foreign-key and API rejection
- Migration completeness and idempotency

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (24 files, 102 tests)
npm run test:integration       PASS (14 files, 60 tests; real PostgreSQL registry and worker FK included)
npm run build                  PASS (28 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
