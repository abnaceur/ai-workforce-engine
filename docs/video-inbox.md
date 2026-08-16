# Video Inbox

The `@1122/media` package implements Mounir's workstation-backed media inbox.
It scans only the worker-owned `/workspace/media/incoming` directory and writes
derived artifacts only to `/workspace/media/processed`.

The scan boundary accepts `mp4`, `mov`, `mkv`, and `webm` files with safe base
names. It uses `ffprobe` for duration, codecs, dimensions, and size, and
`sha256sum` for idempotent discovery. Metadata and processing state are stored
in PostgreSQL; repeated scans do not create duplicate records.

Long-video processing performs the following real operations inside the
worker's running workstation:

```text
extract 16 kHz mono WAV with ffmpeg
→ transcribe through the configured STT service
→ select non-overlapping transcript highlights
→ render H.264/AAC shorts with ffmpeg
→ persist titles, captions, transcript, and artifact paths
→ enter approval_required
```

`SpeechWorkstationMediaTranscriber` reads the extracted artifact through the
workstation-manager boundary and supplies it to `SpeechRecognitionService`.
Provider credentials therefore remain within the speech provider and are never
written into prompts or media records.

Processing failures are recorded as `failed` and may be retried explicitly.
Generated media is never published automatically. It remains
`approval_required` and proceeds through the content approval and provider
publishing abstractions.
