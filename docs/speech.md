# Speech

`@1122/speech` defines provider-neutral speech boundaries and production schedulers. Worker, chat, avatar, meeting, and task code do not import provider SDKs.

## Speech recognition

An `STTProvider` declares its supported audio media types and whether it can preserve streaming input, timestamps, and speaker labels. It receives bounded audio as an `AsyncIterable<Uint8Array>` plus language, source, and cancellation metadata. The normalized result contains transcript text, optional confidence and duration, chronological timestamped segments, and provider/source identity.

Audio sources are explicit:

```text
microphone — an operator capture session
meeting    — a persisted meeting UUID with optional speaker identity
upload     — a persisted workspace-file UUID
```

`HttpSTTProvider` is the first production adapter. It streams the request body to a configurable HTTP(S) endpoint and reads a bounded JSON result. Authorization remains inside the adapter. It rejects embedded URL credentials/query/fragment data, header injection, unsupported media declarations, oversized responses, provider authentication/rate-limit failures, and malformed result data using stable error codes.

`SpeechRecognitionService.transcribe()` returns a cancellable handle immediately. It enforces bounded concurrency, queue depth, total timeout, declared and observed audio sizes, provider selection, and media support. Queued cancellation releases capacity and active cancellation aborts the provider signal. Timestamps and speaker labels are requested only when both the caller and provider support them.

Recognition emits content-free lifecycle events:

```text
transcription.started
transcription.completed
transcription.cancelled
transcription.failed
```

Events contain worker/transcription/source identity and a sanitized failure code only. Transcript text, audio, credentials, and raw provider responses never enter the event bus.

## Speech synthesis

### Provider contract

A `TTSProvider` declares its ID, supported formats, and streaming capability, then accepts a structured request:

```text
speech ID
text
voice profile
language
style / tone / stability / speed / pitch
audio format
AbortSignal
```

It returns content type, format, optional length/duration metadata, and an `AsyncIterable<Uint8Array>`. Audio can therefore reach a client as provider chunks arrive. Non-streaming providers use the same contract with a one-chunk iterable.

`HttpTTSProvider` is the first production adapter. It sends a bounded JSON request to a configurable HTTP(S) endpoint and streams the response body without buffering it first. Authorization remains inside the adapter. It rejects URL credentials/query/fragment data, header injection, unsupported formats, non-audio content, oversized declared or streamed bodies, authentication failures, rate limits, and unavailable providers using stable error codes. Provider response bodies and raw error text are not retained.

Providers may return optional 1122 viseme timing metadata. The synthesis service validates cue names, ordering, timestamps, duration bounds, weights, and total cue count before exposing immutable cues to avatar playback. Invalid metadata fails the request rather than corrupting face animation.

### Queue and cancellation

`SpeechSynthesisService.synthesize()` returns a handle immediately. The handle exposes the speech ID, current status, audio-result promise, and `cancel()` operation.

Concurrency, queue depth, and total timeout are bounded. A synthesis slot remains occupied until its audio stream completes, is cancelled, fails, times out, or is abandoned by its consumer. Cancelling queued work removes it from queue capacity; cancelling active work aborts the provider signal. Dropping a partially consumed stream cancels it and releases the slot. This prevents an unconsumed stream from blocking later speech indefinitely.

Each request publishes content-free lifecycle events:

```text
speech.started
speech.completed
speech.cancelled
speech.failed
```

Failure events contain a sanitized code, never requested text, credentials, provider bodies, or audio bytes.

### Voice profiles

Voice profiles are provider-neutral and independently validated. Language uses a bounded BCP-47 subset; stability is 0–1, speed is 0.5–2, and pitch is -1–1. Style and tone are bounded descriptive settings.

Mounir's default profile is [voice.json](../workers/mounir/voice.json): professional, serious, steady, and moderately fast. Its logical voice ID can be mapped by the configured provider without embedding provider credentials or business behavior in the speech package.

## Configuration

Platform configuration accepts independent TTS and STT provider settings. Production requires HTTPS and a provider credential whenever either provider is configured. Safe summaries expose provider IDs, bounded numeric settings, and configuration booleans only.

The normal integration suite uses controlled local HTTP streaming servers. It exercises the real Fetch/HTTP/stream boundaries in both directions without making tests depend on live commercial speech accounts.

## Voice conversation loop

`@1122/voice-conversation` composes the two speech schedulers without coupling them to a specific AI provider or persistence implementation:

```text
streamed user audio
→ STT
→ persist user transcript
→ AgentRuntime reasoning with structured context
→ persist worker response
→ TTS
→ streamed response audio
```

`AgentRuntimeVoiceReasoner` gives each turn a unique task identity and passes the transcript as the structured task objective. Worker, domain, memory, policy, and recent-conversation sections come from a `VoiceAgentContextPort`; they are not concatenated into an uncontrolled prompt. Runtime output must be a string or a structured `{ response }` value and is validated before persistence or synthesis.

Only one turn may be active for a worker. Starting another turn performs barge-in: queued or active STT/TTS is cancelled, the reasoning signal is aborted, the old turn becomes `interrupted`, and the new turn publishes `listening`. Cancelling or failing speech also releases the avatar from its speaking state.

Latency measurements are emitted for STT, reasoning, TTS first audio, total time to first audio, and complete turn duration. Telemetry failures do not break a conversation. Turn events contain IDs, state, and sanitized failure codes only; transcript/response text and audio remain in their dedicated persistence and streaming boundaries.
