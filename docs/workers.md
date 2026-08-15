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
```

Create and update bodies are allowlisted. Unknown fields, malformed UUIDs, invalid identifier syntax, blank required text, missing domains, and duplicate active slugs are rejected. Worker deletion is a recoverable soft delete; deleted workers no longer appear in retrieve or list operations, and their status is set to `offline`.

Example create body:

```json
{
  "slug": "mounir",
  "name": "Mounir",
  "role": "Digital Marketing Agent",
  "domainId": "00000000-0000-4000-8000-000000000000",
  "avatarId": "mounir-v0",
  "runtimeProfileId": "codex-default"
}
```

## Current lifecycle operations

Feature 04 provides the lifecycle operations required by worker management:

```text
draft  --activate--> ready
ready/idle/working/waiting/meeting/error --pause--> paused
paused --resume--> ready
```

Transitions are conditional database writes, so simultaneous requests cannot both apply a stale state change. A missing worker returns `404`; a state conflict or duplicate slug returns `409`; invalid input or an unavailable domain returns `400`.

Feature 05 owns the exhaustive canonical state graph, including provisioning, work, meeting, error, and offline transitions plus domain-event emission. API controllers remain transport adapters and do not implement that graph themselves.

## Runtime operation

Set the application and database configuration described in `docs/configuration.md` and `docs/database.md`, then run:

```bash
npm run build
npm start --workspace @1122/api
```

On startup, the API validates configuration, connects to PostgreSQL, and applies checked-in migrations before accepting traffic. Responses contain `x-request-id`. Production access logs emit structured completion records with request ID, method, path, status code, and duration; query strings and request bodies are excluded.
