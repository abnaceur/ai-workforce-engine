# Text Chat

`@1122/chat` routes an operator turn without coupling the HTTP layer to tasks, PostgreSQL, a particular AI provider, or the browser UI. `WorkerChatService` uses the existing worker, conversation, and task service contracts.

## Outcomes

Every accepted turn is first persisted as a user-authored conversation message. Workspace file attachments are references to registered `workspace_files`; composite database foreign keys reject files belonging to another worker or message.

The conservative intent router produces one of two outcomes:

```text
explicit action request -> canonical queued task
question / ambiguous turn -> conversation response requested
```

Action requests include their conversation ID, source message ID, and attachment IDs in bounded task input. Their idempotency key is derived from the persisted message ID, and the source message is linked back to the resulting task so status survives reloads. Non-actionable turns persist and publish `conversation.response.requested`. The API's Codex chat consumer answers that exact message with the worker's structured context and persists the real assistant turn. When Codex chat is explicitly disabled (the default in tests), the response remains requested for an external consumer. Provider failures return a stable 503 error and never insert fabricated assistant text.

## HTTP API

```text
POST /workers/:workerId/chat
GET  /workers/:workerId/conversations/:conversationId?limit=50
GET  /workers/:workerId/tasks
GET  /settings/voice/realtime
POST /workers/:workerId/voice/sessions
```

The send body requires `operatorId`, `operatorName`, and `content`. It may include an existing `conversationId`, up to 20 registered workspace `attachmentIds`, and a task `priority`. Continuing a conversation requires the same operator participant identity used when it was created.

Conversation reads are worker-scoped and bounded to 1–100 messages. Invalid UUIDs, unknown workers, cross-worker conversations, foreign attachments, oversized content, and invalid priority values are rejected.

## Operator UI

`@1122/web` loads workers from the API and displays the selected worker's avatar thumbnail, name, role, live lifecycle status, persisted conversation, workspace attachment references, composer, response-request status, and task indicators. The worker and conversation can be selected with `?worker=<uuid>&conversation=<uuid>`; successful sends update that URL so a reload restores the same conversation and its task states.

During development and Vite preview, the web server proxies every workforce API namespace (`/workers`, `/domains`, `/skills`, `/worker-creation`, `/worker-templates`, and `/settings`) to `WORKFORCE_API_ORIGIN` (default `http://127.0.0.1:3000`). Production should route the web application and API behind the same origin. If `VITE_API_ORIGIN` is supplied at build time, that explicit API origin is used instead and the deployment must configure its corresponding cross-origin policy. Unexpected HTML responses are reported as an API-routing problem instead of being exposed as a JSON parser error.

## Immersive avatar conversation

Workers with an interactive avatar expose **Talk to worker** from their detail page. The dedicated `?view=voice&worker=<uuid>` view supports an immersive layout and the browser Fullscreen API. When realtime voice is configured, one tap joins a short-lived LiveKit room and opens a continuous WebRTC microphone stream. Local Silero VAD detects turn boundaries and barge-in, so speaking while the worker answers immediately interrupts playback and starts the next turn. The agent sends finalized Whisper transcripts through the same persisted worker-chat and Codex path, then streams Kokoro audio back into the room. Provider credentials and the LiveKit signing secret remain server-side.

If realtime voice is not configured, the UI falls back to bounded `MediaRecorder` capture through the workforce API and then browser recognition. Fallback responses prefer the API's OpenAI-compatible TTS endpoint and use operating-system synthesis only when needed. Every capability check and audio operation remains bounded. If microphone recognition or speech output is unavailable, the typed composer and visible transcript remain usable.

Avatar states follow the turn (`listening`, `thinking`, `speaking`, then `idle`). Speech playback drives the existing lip-sync session, which uses provider visemes when available and Mounir's validated jaw fallback otherwise. The view is responsive down to 320 CSS pixels and honors reduced-motion preferences.
