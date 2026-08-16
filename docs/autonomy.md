# Autonomous Worker Loop

`@1122/autonomy` composes existing worker, task, planning, runtime, and queue
contracts into one bounded execution cycle:

```text
observe one durable queue message
→ verify worker/task ownership and availability
→ claim and start the canonical task run
→ load structured runtime context
→ create a persisted plan for non-trivial work
→ execute and persist each plan step
→ validate the final output
→ complete, cancel, or fail the task
→ return the worker to idle
```

`AutonomousTaskProcessor.handle` is a `TaskQueueHandler`; it contains no polling
or infinite loop. `BullTaskWorker` provides bounded concurrency, cancellation,
timeouts, retry/backoff, and dead-letter handling. Queue priority chooses the
next task.

## Runtime and planning

`ProfileRuntimeResolver` maps versioned worker runtime profiles to providers in
`AgentRuntimeRegistry`. The provider remains replaceable. The default planning
policy treats objectives with at least twelve words or structured input as
non-trivial.

`RuntimeAutonomousPlanner` asks the configured runtime for a structured,
bounded plan through an explicit output contract. It is not a hardcoded or fake
plan. The plan is validated by `TaskPlanningService`, and every step transition
is persisted and emitted as task progress. The first step starts an agent run;
later steps continue that run with the prior output and the next bounded
objective.

Context loading remains a port so platform composition can supply exact worker,
domain, skill, memory, tool, workstation, constraint, and output-contract
sections. Credentials are not part of this interface.

## Outcomes and recovery boundaries

Completed agent output must be finite, plain JSON within the configured size
limit. Missing, class-instance, cyclic, oversized, or otherwise invalid output
fails the task with a validation classification. Agent failures retain their
safe code/category/retryability metadata. Cancellation terminates the canonical
task and the worker does not remain working.

Malformed non-retryable queue contexts are attempted once and written to the
dead-letter queue. Infrastructure failures before task claim may be retried by
BullMQ. More advanced classification and recovery policy is extended in
Feature 65; the processor never starts an uncontrolled retry loop itself.
