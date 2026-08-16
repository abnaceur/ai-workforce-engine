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

## Mounir fallback

The licensed production Mounir GLB has no morph targets and no jaw bone. The Three.js adapter therefore installs a small, initially hidden jaw proxy under the mapped head bone. It follows head animation, becomes visible only for non-silent lip-sync weight, changes opening with the selected source, and is disposed with the avatar. Mounir advertises `speech: true` and retains `visemes: false`, accurately distinguishing fallback speech motion from native viseme support.

Avatar Lab's **Speak** action runs this real fallback for three seconds, reports its selected source, and returns the avatar to idle with a neutral mouth. The browser E2E validates start, completion, neutral reset, and the advertised speech capability. A portrait-mode manual screenshot was also inspected during the active jaw animation.
