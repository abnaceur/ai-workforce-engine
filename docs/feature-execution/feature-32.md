# Feature 32 — Lip Sync

## Status

COMPLETE

## Changed

- Added shared validated viseme-cue timing contracts
- Preserved immutable provider viseme timestamps on synthesized audio
- Added bounded HTTP response headers for duration and viseme metadata
- Added provider-timestamp, audio-energy, and jaw-envelope source priority
- Added byte and float waveform energy derivation with smoothing and noise-floor handling
- Added controller and React runtime lip-sync session APIs
- Reset every mouth target to neutral on stop, unload, interruption, or replacement
- Added a head-bound jaw proxy fallback for Mounir's production GLB without morphs or a jaw bone
- Advertised Mounir speech fallback separately from native viseme capability
- Added a real Avatar Lab speaking preview and neutral reset

## Tests added

- Provider cue selection, timing, crossfade, and priority
- Audio-derived vowel movement and waveform energy calculation
- Changing jaw fallback and complete neutral reset
- Invalid cue, time, weight, duration, and energy rejection
- Avatar controller session integration
- HTTP provider duration/viseme metadata integration
- Production Mounir no-morph fallback preconditions
- Browser speech-start, jaw-source, speech-end, and neutral-state validation

## Manual validation

Avatar Lab was inspected in portrait mode during active speech. The jaw proxy is positioned at Mounir's mouth, follows the production head, and disappears at neutral.

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (30 files, 134 tests)
npm run test:integration       PASS (19 files, 67 tests)
npm run build                  PASS (32 workspaces)
npm run test:e2e               PASS (3 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
