# Tasks

`@1122/task-protocol` defines the transport-neutral task and task-run contracts. `@1122/task-core` owns validation, canonical state machines, transactional PostgreSQL persistence, and event publication. `@1122/task-queue` owns durable Redis/BullMQ delivery without moving queue concerns into the domain package.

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

## Durable delivery

Accepted task messages are retained in Redis and use the task UUID as the BullMQ job ID and deduplication ID. A priority from 0 through 100 is mapped to BullMQ's inverse priority ordering. Workers use bounded concurrency, exponential retry backoff, per-run timeouts, cooperative cancellation through `AbortSignal`, lock renewal, and stalled-job recovery.

Exhausted jobs remain inspectable in the primary queue and are copied to an explicit dead-letter queue with a sanitized error code. Operators can retry a dead letter while resetting queue attempt counters; the dead-letter record is removed only after the retry is accepted. Raw provider error text is not persisted in queue failure records or telemetry.

Queued cancellation removes the job immediately. Active cancellation writes a short-lived Redis marker that every worker polls; it aborts the handler and is terminal without retry or dead-lettering. Handlers must honor the supplied signal for underlying work to stop promptly. Forced worker shutdown stops local polling without completing the locked job, allowing another process to recover it through BullMQ's stalled-job mechanism.

`waitUntilFinished()` uses bounded state polling rather than depending on a transient completion listener, so a Redis reconnect cannot make the caller miss a terminal event. Redis itself must be deployed with persistence appropriate to the environment; the integration suite validates actual stop/start recovery using AOF.

## Execution plans

`TaskPlanningService` lets a running task attempt persist a plan of 2–50 ordered steps. A plan stores a bounded summary; each step stores its position, title, objective, lifecycle, optional JSON output or structured error, and execution timestamps. Plans belong to an exact task-run pair, preventing one task from attaching progress to another task's attempt.

```text
active plan
  pending step --start--> in_progress --complete--> completed
                                      --fail--> failed
  all steps completed ---------------> completed plan
  failed step ------------------------> failed plan
  task cancelled ---------------------> cancelled plan
```

Only the first incomplete step may start, and a partial unique index prevents two in-progress steps. Row locks serialize concurrent progress writes. Completing a step recomputes persisted progress; completing the final step atomically sets the plan to 100% and records its finish time. A failed step cancels unstarted steps while preserving completed work and the structured failure.

Tasks that do not create a plan are treated as trivial and retain the ordinary lifecycle. Once a run creates a plan, task completion is rejected until that plan completes. Task failure or cancellation terminates an active plan and its unfinished steps. Retrying creates a new run that may receive a new plan while every earlier plan remains reproducible. Plan creation and each progress mutation append typed events in the same transaction, then publish them for operator views.

## Human approval gates

`@1122/approvals` can pause a running task and run around a proposed sensitive action. The immutable request identifies the worker, task, run, action, resource, reason, bounded summary, and expiry. A request moves both lifecycles to `waiting` in the same transaction; ordinary `TaskService.resume()` is rejected while the gate remains unresolved.

```text
approval_required --operator--> approved
                  --operator--> rejected
                  --deadline--> expired
```

Approval, rejection, and expiry are final decisions serialized with a row lock. Each resumes the task so the agent can either execute the approved action or respond to denial. An approval received after its deadline becomes `expired`, never approved. Task failure or cancellation rejects an unresolved request so no orphan gate remains.

Sensitive tools require both permission and a matching approved request. The approval is tied to the exact worker/task/run/action, must still be within its expiry window, and is consumed atomically once. It cannot be replayed, transferred to another tool, or used to bypass the task lifecycle.
