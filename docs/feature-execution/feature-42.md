# Feature 42 — Video Inbox

## Status

COMPLETE

## Changed

- Added worker-owned media inbox discovery with content hashing
- Added persisted media metadata, transcript, state, and short outputs
- Added real `ffprobe`, `sha256sum`, and `ffmpeg` workstation execution
- Added the production speech-recognition bridge for extracted audio
- Added deterministic, non-overlapping highlight selection
- Added generated titles and captions derived from transcript evidence
- Required explicit approval before generated media can be published
- Recorded failures and allowed explicit retry without fake completion

## Tests added

- Highlight selection, overlap prevention, invalid segment, and path unit tests
- Real PostgreSQL discovery and state persistence
- Real generated MP4 probing, audio extraction, and H.264/AAC short rendering
- Idempotent repeat scan and approval-required output validation
- Migration schema validation

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (37 files, 152 tests)
npm run test:integration       PASS (21 files, 75 tests)
npm run build                  PASS (36 workspaces)
npm run test:e2e               PASS (8 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
