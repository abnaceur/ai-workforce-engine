# Domain Events

`@1122/events` defines the transport-independent event envelope and internal event bus. Business packages publish domain events through `EventBus`; they do not import WebSocket, Socket.IO, or a client gateway.

## Envelope

Every event contains:

```text
id
sequence (when persisted)
type
schemaVersion
occurredAt
subject
correlation
data
```

Event data is selected from the TypeScript `EventDataMap`, so a handler subscribed to `task.progress`, for example, receives the task-progress contract rather than `unknown`. Envelopes and their immediate data, subject, and correlation objects are immutable copies.

The initial registry covers:

```text
worker.created / provisioning / ready / idle / started / waiting
worker.listening / meeting / paused / error / offline
task.created / claimed / started / plan.created / progress / waiting / resumed / completed / failed / cancelled / retried
approval.required / approved / rejected / expired
memory.created / deleted
conversation.created / message.created / response.requested
knowledge.ingested / deleted
workstation.ready / stopped
agent.thinking / tool.started / tool.completed
tool.presentation
speech.started / completed / cancelled / failed
transcription.started / completed / cancelled / failed
voice.turn.listening / thinking / speaking / completed / interrupted / failed
meeting.joined / left
```

Tool execution uses `agent.tool.started` and `agent.tool.completed`. Both carry worker/task/run correlation and a unique tool-call ID; completion adds only a success flag. Inputs, outputs, credentials, and error messages do not enter the event envelope.

Task planning persists `task.plan.created` with the exact run, plan, and step count. Each step transition persists `task.progress` with run/plan/step correlation, the step status, computed percentage, and the bounded step title as its operator-facing message.

Approval requests publish a task waiting event followed by `approval.required`. A decision publishes the approval terminal event followed by task resumed, all with worker/task/run/approval correlation. Task termination automatically rejects an unresolved gate and persists that rejection before the terminal task event.

Memory creation and soft deletion persist content-free `memory.created` and `memory.deleted` events. The content, metadata, retrieval query, and result text never enter the event payload.

Conversation creation and message persistence emit `conversation.created` and `conversation.message.created`. These events carry conversation, worker, optional task, message, and role identifiers only; conversation text and attachments remain outside the event envelope.

Conversational chat turns additionally persist `conversation.response.requested`. The event identifies the exact user message that needs an agent-runtime response without copying its content into the event stream. Task-oriented turns use the canonical `task.created` event instead.

Knowledge ingestion and deletion emit `knowledge.ingested` and `knowledge.deleted` with resource ID, worker ID, slug, and version. Reference content, metadata, and workspace-file details do not enter the event payload.

Speech synthesis publishes `speech.started` before provider execution and one terminal `speech.completed`, `speech.cancelled`, or `speech.failed` event. Payloads contain only worker/speech identity and a sanitized failure code; requested text, provider credentials, and audio never enter the event bus.

Speech recognition publishes `transcription.started` before provider execution and one terminal `transcription.completed`, `transcription.cancelled`, or `transcription.failed` event. Payloads contain worker/transcription/source identity and a sanitized failure code only; audio, transcript text, speaker labels, credentials, and provider response bodies stay outside the event stream.

The voice-conversation orchestrator publishes `voice.turn.listening`, `voice.turn.thinking`, `voice.turn.speaking`, and one terminal event. These identify the worker, conversation, and turn; failures add only a stable sanitized code. Transcript and response content remain in conversation persistence. Audio remains in the streaming speech boundary.

New event versions must remain backward-compatible or receive a new event type/schema version. Consumers must not infer event data from log strings.

## Internal bus

`InMemoryEventBus` is the first production bus implementation. It provides typed subscription, idempotent unsubscribe, and deterministic publication ordering even when callers publish concurrently. Subscribers run in registration order.

A failing subscriber is reported through the bus error hook and does not block later subscribers or turn an already-committed business operation into an HTTP failure. The default reporter logs only safe event identity and error class—not payloads or arbitrary error messages.

The bus is deliberately not a WebSocket implementation. Feature 07 will subscribe a realtime adapter to this contract.

## Persistence boundary

Worker creation and lifecycle transitions persist `worker_events` in the same PostgreSQL transaction as the worker mutation. Only after the transaction commits does `WorkerService` publish the exact persisted envelope, including its database event ID, sequence, and occurrence time.

This ordering provides:

- no published worker lifecycle event for a rolled-back mutation;
- an ordered database record suitable for replay and reconnect handling;
- no direct dependency from worker business logic to a delivery transport.

The current in-process bus does not claim durable delivery across a process crash between commit and publication. Durable outbox dispatch belongs with the later queue/restart-recovery features; persisted `worker_events` are the replay source.
