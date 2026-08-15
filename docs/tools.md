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

Execution context includes worker, task, and run correlation plus an `AbortSignal`. It deliberately contains no provider credentials. A concrete adapter obtains secrets internally through its own trusted configuration boundary.

## Registry

The in-process registry validates tool and permission identifiers, rejects duplicates, snapshots immutable permission metadata, and lists sorted descriptors without exposing executable functions. It contains only adapters explicitly registered by platform composition; workers do not automatically receive registered tools.

Declared permissions are metadata in Feature 10. Deny-by-default evaluation across platform, worker, domain, tool, and task scopes is implemented by Feature 11 before agent-facing execution is enabled.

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

Inputs, outputs, returned metadata, exception messages, environment variables, and credentials are never included. If the audit store is unavailable, the executor fails closed with `ToolAuditError` rather than reporting an unaudited success.

Provider adapters and their deterministic operations arrive in their relevant features (browser, filesystem, shell sandbox, meetings, social publishing, and media processing). Test-only tools are not production adapters.
