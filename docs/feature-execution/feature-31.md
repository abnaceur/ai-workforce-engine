# Feature 31 — Voice Conversation

## Status

COMPLETE

## Changed

- Added a provider-neutral voice-turn orchestrator over the existing STT and TTS services
- Added persistent user-transcript and worker-response ports
- Added a structured `AgentRuntime` voice reasoner adapter
- Added one-active-turn-per-worker enforcement and barge-in cancellation
- Aborted active recognition, reasoning, and synthesis when a user interrupts
- Added streamed response audio with empty-audio and abandoned-playback handling
- Added STT, reasoning, first-audio, total-to-first-audio, and total-turn latency telemetry
- Added content-free listening, thinking, speaking, completed, interrupted, and failed events
- Extended the avatar event bridge for voice-turn state and cancelled/failed speech recovery

## Tests added

- Complete STT → persistence → reasoning → TTS → streamed-audio loop
- Ordered state events and latency measurements
- Transcript/response/credential exclusion from domain events
- Barge-in during active reasoning followed by a successful replacement turn
- Immediate provider abort during active speech playback
- Invalid identities and unsafe runtime response rejection
- Structured AgentRuntime context and output adaptation
- Avatar recovery from cancelled speech
- Real HTTP streaming STT and TTS integration around a deterministic runtime

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (29 files, 129 tests)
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
