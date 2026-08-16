# Avatar Runtime Bridge

`AvatarRuntimeBridge` translates typed workforce domain events into `avatar.command` protocol messages. It is worker-scoped and avatar-ID-scoped, so the same bridge code operates Mounir or any other registered avatar.

The bridge does not import Three.js and backend business logic does not invoke a renderer. Its output goes through an `AvatarCommandSink`; `AvatarRuntime` supplies a sink backed by `AvatarController.execute` when an event source is provided.

Core mappings include:

```text
worker.ready / worker.idle       → idle
worker.started / agent.thinking  → thinking
worker.waiting / listening       → listening
meeting.joined                   → listening + meeting camera
speech.started                   → speaking
speech.completed/cancelled/failed → prior/latest underlying state
voice.turn listening/thinking/speaking → corresponding avatar state
tool.presentation                → presenting
task.completed                   → idle + success gesture
worker.offline                   → exiting
```

Speech is an overlay state. If a presentation or listening event arrives while speech is active, the avatar remains speaking and restores that newest underlying state when the matching speech ID completes. A completion for another speech ID cannot terminate the active speech.

Cancelled and failed speech restore the underlying state as well. Voice-turn completion, interruption, and failure restore an appropriate idle state, so barge-in immediately removes the speaking pose without backend code calling Three.js.

Persisted decimal sequence values reject stale and out-of-order events. Event IDs suppress duplicates, with a bounded 1,000-ID cache. Events for another worker and malformed sequences are ignored. `bindAvatarRuntimeBridge` depends only on the `subscribeAll` event-source contract, allowing the same consumer to bind the internal bus or a transport adapter.

The React runtime subscribes before model loading and holds at most 100 resulting commands until the avatar is ready. It unsubscribes during teardown and will not flush commands into a destroyed controller.
