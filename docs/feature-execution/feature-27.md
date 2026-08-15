# Feature 27 — Avatar Runtime Bridge

## Status

COMPLETE

## Changed

- Added a transport- and renderer-independent event-to-avatar bridge
- Scoped each bridge to one worker and one avatar ID
- Added canonical idle, thinking, listening, meeting, speech, presentation, completion, failure, pause, error, and exit mappings
- Added `worker.listening` and `tool.presentation` domain-event contracts
- Added speech overlay restoration using exact speech IDs
- Added persistent event-sequence ordering and bounded duplicate suppression
- Rejected malformed sequences and cross-worker events
- Added an event-source binding independent from WebSocket or Three.js
- Connected optional event sources to `AvatarRuntime` through protocol commands
- Bounded commands received before GLB readiness and made teardown race-safe

## Tests added

- Worker isolation and non-Mounir avatar targeting
- Canonical state/emotion/gesture/camera mappings
- Duplicate and out-of-order event rejection
- Malformed sequence rejection
- Speech start, mismatched completion, and underlying-state restoration
- Internal event bus subscription and idempotent disconnect
- Existing Avatar Lab controller and browser regressions

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (25 files, 105 tests)
npm run test:integration       PASS (15 files, 61 tests; event bus binding included)
npm run build                  PASS (28 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
