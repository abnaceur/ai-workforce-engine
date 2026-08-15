# Agent Runtime

`@1122/agent-runtime` is the provider-neutral reasoning boundary. Worker, task, memory, skill, and tool orchestration depend on this contract rather than importing Codex or any future provider directly.

## Runtime contract

Every provider implements:

```text
descriptor
startTask(request) → AgentRun
continueTask(request) → AgentRun
cancel(request) → void
```

The descriptor identifies the provider/version and immutable capabilities. Requests carry worker/task identity, runtime profile, an abort signal, and ordered named context sections. Context values use a JSON-safe type; providers do not receive arbitrary class instances, environment objects, or secrets.

Runs use canonical statuses:

```text
starting
running
waiting
completed
failed
cancelled
```

Output, provider-neutral usage quantities, and redacted error classification are optional typed fields. Pricing assumptions and provider-specific token field names are not part of the core contract.

Completed and interrupted runs may also contain provider-neutral tool-call observations. These contain only the call ID, normalized tool name, status, and timing. Provider arguments, command output, credentials, and raw provider errors are deliberately excluded.

## Registry and lifecycle

`AgentRuntimeRegistry` validates provider/capability identifiers, rejects duplicate providers, binds adapter methods safely, snapshots immutable descriptors, and exposes deterministic sorted discovery. Missing providers fail explicitly.

Only a `waiting` run can continue. Starting, running, or waiting runs can be cancelled; completed, failed, and cancelled runs are terminal. The exported lifecycle guards are shared by future orchestration and provider adapters.

The deterministic runtime used by the contract suite is test-only. The first production provider is `@1122/codex-adapter`; its provider-specific behavior is documented in [codex-runtime.md](./codex-runtime.md).
