# Tools

`@1122/tools` provides the provider-neutral boundary for capabilities that a worker may invoke. Worker and task business logic depend on `WorkerTool`, `ToolRegistry`, and `ToolExecutor`; they do not depend directly on browser, shell, social, meeting, or other provider implementations.

## Contract

Each tool declares a stable name, operator-facing description, required permission identifiers, and an asynchronous execute method:

```ts
interface WorkerTool<Input, Output> {
  name: string;
  description: string;
  permissions: readonly string[];
  execute(input: Input, context: ToolContext): Promise<ToolResult<Output>>;
}
```

Execution context includes worker, task, and run correlation, an optional one-time approval ID, and an `AbortSignal`. It deliberately contains no provider credentials. A concrete adapter obtains secrets internally through its own trusted configuration boundary.

## Registry

The in-process registry validates tool and permission identifiers, rejects duplicates, snapshots immutable permission metadata, and lists sorted descriptors without exposing executable functions. It contains only adapters explicitly registered by platform composition; workers do not automatically receive registered tools. `@1122/auth` enforces deny-by-default platform, domain, worker, assignment, and task policies before this executor can invoke an adapter.

## Execution events and audit

A registered execution emits `agent.tool.started` and `agent.tool.completed` events correlated by `workerId`, `taskId`, `runId`, and a unique `toolCallId`. Successful, failed, aborted, and malformed-result calls receive a final audit record. Unknown-tool attempts receive a `denied` audit record.

`PostgresToolAuditStore` writes immutable `audit_logs` rows with:

```text
actor and worker
task
tool name
result
tool call ID
run ID
duration
error class (failure only)
```

Inputs, outputs, returned metadata, exception messages, environment variables, and credentials are never included. Denied calls add a safe authorization or approval code. If the authorization, approval, or audit store is unavailable, the executor fails closed rather than reporting an unaudited success.

## Human approval boundary

Permission and approval are independent checks. After permission authorization, `ToolExecutor` asks a `ToolApprovalGate` whether the exact invocation may proceed. External publishing, email sending, destructive filesystem access, production modification, spending, and meeting invitations require approval by default. Without a composed persistent gate, those actions fail with `APPROVAL_REQUIRED`; safe read operations continue normally.

`PostgresToolApprovalGate` binds an approved request to the exact worker, task, run, and tool action. It atomically records `consumed_at` before provider invocation. An expired, rejected, mismatched, or replayed approval fails closed and never calls the tool adapter.

Provider adapters and their deterministic operations arrive in their relevant features (browser, filesystem, shell sandbox, meetings, social publishing, and media processing). Test-only tools are not production adapters.

Social provider mutations are registered through `@1122/social` as
`social.publish`, `social.schedule`, and `social.delete`; analytics uses
`social.analytics`. Provider credentials remain internal to the adapter and
are never included in tool input, prompt context, audit metadata, or results.
