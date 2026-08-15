# Speech Synthesis

`@1122/speech` defines the provider-neutral text-to-speech boundary and the production synthesis scheduler. Worker, chat, avatar, and task code do not import a provider SDK.

## Provider contract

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

## Queue and cancellation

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

## Voice profiles

Voice profiles are provider-neutral and independently validated. Language uses a bounded BCP-47 subset; stability is 0–1, speed is 0.5–2, and pitch is -1–1. Style and tone are bounded descriptive settings.

Mounir's default profile is [voice.json](../workers/mounir/voice.json): professional, serious, steady, and moderately fast. Its logical voice ID can be mapped by the configured provider without embedding provider credentials or business behavior in the speech package.

## Configuration

Platform configuration accepts `TTS_PROVIDER`, `TTS_ENDPOINT`, `TTS_API_KEY`, `TTS_MAX_CONCURRENCY`, and `TTS_TIMEOUT_MS`. Production requires HTTPS and a provider credential whenever TTS is configured. Safe summaries expose configuration state only.

The normal integration suite uses a controlled local HTTP streaming server. It exercises the real Fetch/HTTP/stream boundary without making tests depend on a live commercial speech account.
