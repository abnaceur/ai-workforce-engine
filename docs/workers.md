# Workers

Workers are an independent workforce domain. They reference an avatar, runtime profile, workstation profile, and domain by identifier; they do not embed avatar rendering or role-specific marketing logic.

## API

The NestJS API exposes:

```text
POST   /workers
GET    /workers
GET    /workers/:id
PATCH  /workers/:id
DELETE /workers/:id
POST   /workers/:id/activate
POST   /workers/:id/pause
POST   /workers/:id/resume
GET    /workers/:id/skills
POST   /workers/:id/skills/:skillId
DELETE /workers/:id/skills/:skillId
```

Create and update bodies are allowlisted. Unknown fields, malformed UUIDs, invalid identifier syntax, blank required text, missing or inactive domains or avatars, and duplicate active slugs are rejected. Domain and avatar availability are checked inside the worker write transaction. PostgreSQL also enforces the avatar catalog relationship. Worker deletion is a recoverable soft delete; deleted workers no longer appear in retrieve or list operations, and their status is set to `offline`.

Example create body:

```json
{
  "slug": "mounir",
  "name": "Mounir",
  "role": "Digital Marketing Agent",
  "domainId": "00000000-0000-4000-8000-000000000000",
  "avatarId": "mounir",
  "runtimeProfileId": "codex-default"
}
```

## Canonical lifecycle

`@1122/worker-core` owns the renderer- and transport-independent state machine. The ordinary operating path is:

```text
draft → provisioning → ready → idle → working → idle
```

Additional normal transitions are `working → waiting`, `waiting → working`, `idle → meeting`, and `meeting → idle`. Every state may move to `paused`, `error`, or `offline`; resume moves `paused → ready`. A state cannot transition to itself. The exported pure state machine is the source of truth for valid and invalid transitions.

The activation endpoint traverses `draft → provisioning → ready`. Controllers remain transport adapters and never encode transition rules.

Each successful transition writes both the worker status and a versioned `worker_events` record in one database transaction. The event payload records `schemaVersion`, `from`, and `to`; event ordering uses the database sequence. Conditional updates prevent two simultaneous requests from applying the same stale transition. If event persistence fails, the status update rolls back. Soft deletion atomically moves the worker to `offline` and emits `worker.offline`.

After commit, `WorkerService` publishes the exact persisted envelope through the `@1122/events` internal bus. Worker code has no WebSocket dependency; realtime delivery is a subscriber concern.

A missing worker returns `404`; a state conflict or duplicate slug returns `409`; invalid input or an unavailable domain returns `400`.

## Runtime operation

Set the application and database configuration described in `docs/configuration.md` and `docs/database.md`, then run:

```bash
npm run build
npm start --workspace @1122/api
```

On startup, the API validates configuration, connects to PostgreSQL, and applies checked-in migrations before accepting traffic. Responses contain `x-request-id`. Production access logs emit structured completion records with request ID, method, path, status code, and duration; query strings and request bodies are excluded.
