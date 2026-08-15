# Feature 30 — Speech Recognition

## Status

COMPLETE

## Changed

- Added provider-neutral STT, audio-source, transcript, segment, and recognition-handle contracts
- Added bounded streaming input for microphone, meeting, and uploaded-recording audio
- Added a configurable production HTTP streaming provider adapter
- Added bounded provider selection, concurrency queueing, timeouts, cancellation, and audio limits
- Preserved confidence, timestamps, and speaker/source metadata when supported
- Added strict provider descriptor, request, source, transcript, and segment validation
- Added typed STT environment configuration with production HTTPS/credential requirements
- Redacted credentials, provider errors, transcript text, and audio from diagnostics and events
- Added `transcription.started`, `transcription.completed`, `transcription.cancelled`, and `transcription.failed` domain events

## Tests added

- Microphone streaming with confidence and timestamps
- Meeting speaker metadata and uploaded-recording identity
- Active and queued cancellation, timeout abort, and queue-capacity recovery
- Declared and observed audio-size enforcement
- Unsafe source, media type, provider descriptor, and provider transcript rejection
- STT configuration validation and secret redaction
- Real local HTTP streaming request, authorization, metadata headers, and JSON response integration

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (28 files, 122 tests)
npm run test:integration       PASS (18 files, 66 tests)
npm run build                  PASS (31 workspaces)
npm run test:e2e               PASS (3 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
