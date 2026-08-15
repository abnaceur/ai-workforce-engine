# Tasks

`@1122/task-protocol` defines the transport-neutral task and task-run contracts. `@1122/task-core` owns validation, canonical state machines, transactional PostgreSQL persistence, and event publication. Queue infrastructure is deliberately outside the domain package and is introduced by Feature 19.

## Lifecycle

A new task is created and queued in one durable operation because `queued` is the first canonical task status. `create()` and `queue()` therefore expose the same operation without introducing a hidden pre-queue state.

```text
queued --claim--> running --complete--> completed
                         --wait--> waiting --resume--> running
                         --fail--> failed --retry--> queued
queued/running/waiting --cancel--> cancelled
```

Claiming atomically locks the task, changes it to `running`, and creates a numbered `pending` run. Starting execution changes that run to `running`. Runs can wait, resume, complete, fail, or cancel in lockstep with their task. A failure may be recorded before runtime start so provider/bootstrap failures do not leave claimed tasks hanging. Retry preserves every prior run and creates the next attempt only when the task is claimed again.

Every invalid transition is rejected by the same pure state machines used by the repository. PostgreSQL row locks serialize claim and transition races, while a partial unique index guarantees at most one pending/running/waiting run per task.

## Persistence and events

Task creation and every state mutation append a typed `worker_events` record in the same transaction. The service publishes that persisted event to the transport-independent event bus after commit:

```text
task.created
task.claimed
task.started
task.waiting
task.resumed
task.completed
task.failed
task.cancelled
task.retried
```

Run events include `runId` correlation. Failed runs persist a structured error contract, completed runs persist JSON output, and all terminal rows receive finish timestamps. Task input, context snapshots, outputs, and errors are constrained to bounded JSON values; non-finite numbers, cycles, class instances, functions, and oversized payloads are rejected.

Idempotency keys are unique per worker. Parent tasks must belong to the same worker, and inactive or missing workers cannot receive new tasks.

## Current boundary

Feature 18 provides durable domain state and transaction-safe claiming. Feature 19 adds Redis/BullMQ delivery, backoff, timeouts, dead-letter behavior, cancellation propagation, and restart recovery. The current implementation does not claim that a PostgreSQL row alone is a process-restart-safe delivery queue.
