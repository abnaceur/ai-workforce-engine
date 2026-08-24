# Security

The engine applies deny-by-default controls at both the application and workstation boundaries. A worker capability or installed executable does not grant permission to use a tool; the permission evaluator must separately authorize the concrete action.

## Workstation isolation

Worker workstations run as UID/GID 1122 with no Linux capabilities and `no-new-privileges`. The image root is read-only. Docker's default seccomp and AppArmor policies remain active, IPC is private, and the container has no network attachment. The host filesystem, Docker socket, platform secrets, and other workers' volumes are never mounted.

Each workstation has explicit CPU, RAM, PID, shared-memory, tmpfs, and workspace limits. Workspace writes through the manager fail before exceeding the aggregate quota. A per-file `fsize` ulimit and container-side aggregate monitor also cover commands executed inside the workstation. If the aggregate monitor detects an over-quota workspace, it stops the workstation with a non-success status rather than continuing outside policy.

The dedicated workstation-manager service is the only component that invokes Docker. Its internal HTTP API requires a secret token, and production endpoints require HTTPS. Commands are passed as argument arrays, execute as the worker identity, and are bounded by workspace cwd, timeout, output, and environment policies. File operations normalize paths, reject traversal and symlink escapes, and have transfer-size limits.

Meeting screen sharing has a second authorization layer beyond the
`meeting.screen.share` permission. Each source is explicitly registered to one
worker with an exact kind and ID and classified as `shareable` or `protected`.
The default policy denies all sources; disabled, protected, missing,
kind-mismatched, and cross-worker sources never reach a provider. Approved
workstation frames retain authenticated manager access, byte/rate limits, and
ownership validation, while raw provider or manager credentials never enter
meeting metadata.

## Verification

`tests/integration/workstation-security.test.ts` builds the production Dockerfile and inspects and exercises the real kernel/container boundary. It verifies identity, capabilities, privilege flags, seccomp, AppArmor, network and IPC modes, cgroup/resource limits, host and secret isolation, cross-worker volume separation, filesystem restrictions, and disk quota behavior.

Later security features extend these controls across secrets storage, tool sandboxing, authentication, uploads, WebSocket identity, and the full adversarial release suite.
