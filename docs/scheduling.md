# Scheduling

`@1122/scheduling` persists recurring worker work independently from any one
process. A schedule records:

```text
worker
name and version
five-field cron expression
IANA timezone
enabled state
task title, objective, input, and priority
next run
last run, task, outcome, and failure
```

Cron evaluation uses `cron-parser` behind the package's `nextCronRun()`
boundary. The engine accepts standard five-field expressions and validates the
IANA timezone with DST-aware calendar evaluation. Disabled schedules have no
next run; enabling or changing cron/timezone recomputes it from the supplied
clock.

## Durable dispatch

`SchedulingEngine.tick()` claims due rows with PostgreSQL
`FOR UPDATE SKIP LOCKED`, so multiple orchestrators may poll concurrently
without creating duplicate work. A claim receives a bounded lease and advances
the schedule to its next future occurrence. Missed periods are coalesced into
one due run instead of creating an unbounded backlog.

Every claim creates a canonical queued task through `TaskService`, including
schedule ID, run ID, scheduled time, and timezone in task input. Its stable
idempotency key is:

```text
schedule:{scheduleId}:{scheduledFor ISO timestamp}
```

If a process stops after task creation but before acknowledging the schedule
run, another tick recovers the expired lease, finds the already-created task by
that key, and completes the run without duplication. Failed task creation is
persisted on both the run and schedule, while the next occurrence remains
available.

The orchestrator should call `tick()` from a bounded timer or queue job. The
scheduling package does not create an uncontrolled infinite loop.
