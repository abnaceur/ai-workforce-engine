# Avatar Lip Sync

Feature 32 extends the existing avatar controller and Three.js adapter; it does not replace the avatar runtime.

## Source priority

`AvatarLipSync` selects exactly one source for a speech playback session:

```text
validated provider viseme timestamps
↓ unavailable
normalized audio energy samples
↓ unavailable
deterministic jaw envelope
```

Provider cues contain a 1122 viseme, start/end milliseconds, and optional weight. `SpeechSynthesisService` validates and freezes at most 10,000 chronological cues before returning them in `AudioResult`. The generic HTTP provider accepts optional bounded `x-1122-visemes` JSON and `x-1122-audio-duration-ms` response headers; malformed or out-of-duration values fail the synthesis safely.

For audio-derived animation, a browser analyser can pass its time-domain byte or float window through `audioEnergy()` and supply the normalized result with the media element's elapsed time. The controller smooths the value, removes the noise floor, and alternates open vowel shapes. It does not inspect compressed bytes as though they were waveform samples.

When neither source exists, a changing jaw envelope prevents a static speaking face. `stop()` zeroes every viseme immediately, including after cancellation or interruption.

## Mounir native speech animation

The production RocketBox Mounir GLB provides 15 native speech targets using the
runtime's `viseme_*` naming contract, plus `jawOpen` and 52 ARKit facial shapes.
Provider cues and audio energy therefore drive the authored face directly.
The adapter's generated jaw proxy remains available only as a compatibility
fallback for other GLBs that advertise speech without native mouth targets.

Avatar Lab's **Speak** action exercises the selected lip-sync source for three
seconds and returns every speech morph to neutral. Asset validation separately
requires all 15 native visemes and the principal expression, blink, gaze, and
jaw targets in the Mounir production GLB.
