# Permissions

`@1122/auth` is the deny-by-default authorization boundary for worker tool execution. Authorization runs inside `ToolExecutor` before a provider adapter receives input, so an unauthorized request cannot invoke browser, shell, filesystem, social, meeting, or other side effects.

## Authorization lattice

Every permission declared by a tool must satisfy all of these checks:

1. The permission exists in the persisted tool version's declaration.
2. The worker's exact tool assignment includes the permission.
3. Platform policy explicitly allows the permission.
4. Either the worker or its domain explicitly allows the permission.
5. Any applicable task restriction allows it.
6. No applicable platform, domain, worker, or task policy denies it.
7. Any action classified as an external or destructive side effect has an approved, unexpired, matching one-time gate.

Missing data denies access. An explicit deny at any scope overrides every allow. Tool assignment and task policy can narrow existing authority but cannot grant authority missing from the platform and principal layers.

## Persisted policies

`permission_policies` stores one allow or deny decision for a permission at these scopes:

```text
platform (no scope ID)
domain   (domain ID)
worker   (worker ID)
task     (task ID)
```

`PostgresPermissionPolicyRepository` performs idempotent set/remove operations. `PostgresToolAuthorizer` also verifies that:

- the worker is active in an execution-capable state;
- the task belongs to that worker and is running or waiting;
- exactly one active version of the named tool is assigned;
- runtime-required permissions match both persisted tool metadata and assignment permissions.

Ambiguous assignments deny execution instead of merging permissions across tool versions.

## Denied execution

A denied request never emits `agent.tool.started` and never calls the adapter. It appends an immutable audit row with result `denied`, the safe denial code, and correlation identifiers. Inputs, outputs, credentials, and policy contents are excluded. If authorization or audit infrastructure fails, execution fails closed.

Policy administration is kept behind the internal repository until authenticated admin APIs are introduced. Exposing unauthenticated permission mutation endpoints would undermine this boundary.

An allow decision grants capability but does not constitute human approval. Approval resolution must be exposed only through an authenticated operator boundary, which supplies the trusted operator identity to `ApprovalService`.
