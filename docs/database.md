# Database

The persistence foundation uses PostgreSQL through TypeORM. Schema synchronization is permanently disabled; checked-in migrations are the only mechanism that changes a database schema.

## Configuration

Database processes require:

```text
DATABASE_URL=postgresql://user:password@host:5432/database
DATABASE_POOL_SIZE=10
```

`DATABASE_POOL_SIZE` is optional and must be an integer from 1 through 100. Connection URLs are validated before a connection is attempted, and validation errors never echo the URL or its credentials.

## Initial schema

The first transactional migration creates:

```text
workers
domains
skills
worker_skills
tools
worker_tools
tasks
task_runs
task_plans
task_plan_steps
worker_events
domain_versions
memory_entries
permission_policies
workstations
workspace_files
meeting_sessions
audit_logs
approval_requests
conversations
conversation_participants
conversation_messages
conversation_tool_calls
conversation_attachments
knowledge_resources
knowledge_chunks
avatars
avatar_versions
worker_recruitments
worker_readiness_checks
```

The schema includes PostgreSQL enums, check constraints, foreign keys, partial unique indexes for soft-deletable definitions, query indexes, UTC-aware timestamps, and automatic `updated_at` triggers. Mutable definitions and recoverable worker resources use `deleted_at`; domain versions, versioned skill snapshots, task runs, events, permission policies, and audit history are retained instead of soft-deleted. Skill rows contain the normalized definition path, SHA-256 content hash, allowed tools, and complete parsed definition snapshot. Tool executions append redacted success, failure, or denied records to `audit_logs`; inputs, outputs, and exception messages are excluded.

`workspace_files` records the owning worker, optional task, canonical path, creator type and identity, source, MIME type, byte length, SHA-256 digest, arbitrary non-secret metadata, and timestamps. A composite foreign key prevents a task owned by one worker from being attached to another worker's file. Active paths are unique per worker, while soft deletion preserves provenance and permits an intentional replacement.

Task idempotency is scoped to the owning worker. `task_runs` includes an automatic update timestamp and a partial unique index that permits at most one active attempt per task while retaining every terminal attempt.

Each row in `task_plans` belongs to an exact task/run pair, so retries retain their original plan and may create a new one. Ordered `task_plan_steps` have database-enforced unique positions and at most one in-progress step per plan. Plan and step status enums, progress bounds, foreign keys, timestamps, and indexes make progress queryable without reconstructing it from event text.

`approval_requests` binds a proposed action to one worker, task, and run. It stores a bounded non-secret summary, expiry, operator decision, and one-time consumption timestamp. Composite foreign keys prevent cross-worker or cross-run attachment, while a partial unique index permits at most one unresolved gate per run.

Memory entries use the same composite task/worker ownership rule. A partial GIN full-text index supports active-content retrieval, while worker/importance/time and tag indexes support bounded ranking and filtering without scanning or injecting the complete history into runtime context.

Conversations persist participants, messages, task/run-linked tool calls, and workspace-file attachments. Composite keys enforce exact worker, conversation, message, task, run, and file ownership. Ordered message indexes support bounded restart-safe continuation without reading an entire conversation into memory.

Knowledge resources are immutable, monotonically versioned worker references. Each resource owns deterministically ordered, hashed text chunks with a PostgreSQL full-text index. Exact resource/file ownership is enforced by composite keys, and retrieval selects only the highest recorded version so deletion cannot resurrect stale guidance.

`avatars` stores logical catalog identities and their current versions. Immutable `avatar_versions` rows retain model path, license, capabilities, animations, face/viseme flags, validated manifest snapshot, and content hash. `workers.avatar_id` is a real foreign key to this catalog; application writes additionally require an active avatar.

`worker_recruitments` persists one recruitment lifecycle per worker, including
the exact job definition and optional template/profile references.
`worker_readiness_checks` stores the latest independently queryable readiness
result for each required subsystem. Worker activation is permitted only while
the recruitment is in `ready_to_hire`; successful hiring preserves the checks
and timestamp for audit and reproduction.

## Migrations and seed

From the repository root, after setting `DATABASE_URL`:

```bash
npm run db:migrate --workspace @1122/database
npm run db:seed --workspace @1122/database
```

Migrations run inside a transaction and are safe to invoke repeatedly. The seed is also idempotent. It installs the Digital Marketing system domain with its immutable version-1 snapshot and Mounir's immutable avatar `0.1` catalog entry; worker creation remains the responsibility of the later bootstrap feature. Domain changes made through the application atomically update the current definition and append a snapshot to `domain_versions`.

Application services should call `initializeDatabase`, then run approved migrations during a controlled bootstrap stage. Business operations that span multiple writes should use `withTransaction`.

## Integration testing

`npm run test:integration` starts a disposable `postgres:17-alpine` container on a random loopback port, applies the migrations twice, executes real SQL, and destroys the container. Docker is therefore required for the database integration gate. The suite verifies the complete table set, migration idempotency, seed idempotency, constraints, foreign keys, workspace-file provenance and ownership, task-plan/run isolation, conversation restart recovery and ownership, soft-delete replacement, timestamp behavior, and transaction rollback.
