# Worker Workstations

The Feature 14 workstation is a real Docker image for dedicated worker execution. It is not a task simulator or an in-process shell. `docker/workstation/Dockerfile` builds the versioned image `1122/worker-workstation:0.1.0`, while `@1122/workstation-client` exposes the matching typed profile contract for later orchestration and manager services.

## Image contract

The image uses a digest-pinned Node.js 22 Debian base and contains:

- Bash and standard Linux filesystem utilities;
- Node.js and npm;
- Git;
- Chromium browser runtime;
- FFmpeg;
- Codex CLI `0.147.0`;
- `tini` as PID 1 for signal and child-process handling.

The container runs as the non-root `worker` identity:

```text
user     worker
uid      1122
gid      1122
home     /home/worker
workspace /workspace
```

`/home/worker` and `/workspace` are owned by the worker with mode `0700`. `/workspace` is declared as the persistent volume target and remains the default working directory. A health check verifies identity, paths, write access, and all required executables. The default command keeps the workstation available for manager-controlled execution; it does not pretend to execute tasks.

Build locally:

```bash
docker build --quiet \
  --tag 1122/worker-workstation:0.1.0 \
  --file docker/workstation/Dockerfile \
  docker/workstation
```

## Typed profiles

`createWorkstationProfile()` validates immutable workstation configuration before orchestration uses it. Profiles require:

- a valid profile identifier;
- an image with an explicit version tag or SHA-256 digest (`:latest` is rejected);
- unique known capabilities;
- unique namespaced approved-tool declarations.
- the four canonical workspace directories and any catalogued profile extensions.

The profile's approved tools describe what may be exposed inside that workstation. They do not grant engine permissions: the deny-by-default permission system remains authoritative for each tool call.

## Workspace layout and provenance

Every workstation materializes these private, writable directories when its persistent volume starts:

```text
/workspace/inbox
/workspace/current
/workspace/output
/workspace/archive
```

The Mounir digital-marketing profile additionally enables:

```text
/workspace/media/incoming
/workspace/media/processed
```

Layouts are immutable profile data propagated through container labels and environment, so the manager can recover them after a process restart. Unknown, missing-standard, or duplicate directory metadata fails closed. The image entrypoint creates directories with mode `0700`, and the health check validates every configured directory.

`@1122/workspace` coordinates physical file transfer through the manager with persistent `workspace_files` metadata. A registered file records its worker, optional task, creator, creation time, source, MIME type, byte length, SHA-256 digest, and extensible metadata. Paths must be canonical files below a configured directory. The service denies cross-worker workstation access, rolls back provisional metadata after a failed physical write, and verifies size and digest on reads so silent file replacement is detected.

## Workstation manager

`@1122/workstation-manager` is the dedicated Docker control-plane service. The main API communicates through `HttpWorkstationManagerClient`; it does not import the Docker runner or mount the Docker socket.

The authenticated manager API provides:

```text
POST   /workstations
GET    /workstations/:id
DELETE /workstations/:id
POST   /workstations/:id/start
POST   /workstations/:id/stop
POST   /workstations/:id/restart
GET    /workstations/:id/health
POST   /workstations/:id/exec
POST   /workstations/:id/files
GET    /workstations/:id/files
GET    /workstations/:id/logs
```

Every request requires `x-workstation-manager-token`. The HTTP client accepts HTTPS endpoints, with loopback HTTP allowed for local development and tests, and never places its token in request bodies or errors.

Containers and volumes carry `ai.1122.*` management labels. The service resolves every operation from those labels rather than an in-memory map, so a manager restart can recover and control existing workstations. Duplicate identity labels fail closed.

Create applies validated CPU, RAM, PID, and workspace limits and only resolves images from the manager's configured profile registry. Every container uses a read-only root filesystem, drops all Linux capabilities, enables `no-new-privileges`, uses the default seccomp and AppArmor profiles, receives a private IPC namespace, and has no external Docker network. Writable tmpfs mounts for `/tmp` and `/home/worker` are size-bounded and use `nosuid` and `nodev`; `/tmp` is also `noexec`.

Exec uses argument arrays, the non-root worker identity, a `/workspace` cwd boundary, bounded time/output, and a fixed timeout wrapper. Secret-bearing environment variable names are rejected. File reads and writes are size-limited, constrained to `/workspace`, reject symlink escapes, and perform an aggregate quota preflight. The image also receives an `fsize` ulimit and an independent aggregate workspace monitor that stops the workstation when its quota is exceeded. This layered strategy is used because Docker named volumes do not expose a portable per-volume hard quota on every storage driver. Log reads are tail- and byte-bounded.

Destroy removes the container and its managed volume by default. `retainWorkspace=true` explicitly preserves the volume.

## Current boundary

Features 14–17 supply the production image, dedicated lifecycle manager, enforced isolation policy, canonical filesystem layout, and persistent file provenance. The main API must never mount the Docker socket directly. Workstations receive no platform environment or host mounts, cannot address one another because networking is disabled, and use a unique named workspace volume resolved from manager-owned labels.

## Operator inspection

The worker detail Workstation tab is an explicitly read-only operator view. Its
periodically refreshed snapshot combines the latest persisted workstation state,
active task, audited browser/terminal/tool activity, and bounded recent workspace
file metadata. Tool activity is classified from registered tool names in immutable
audit records; it is not supplied by the worker as a display claim.

The view intentionally provides no remote-control command and reports
`remoteControlAvailable: false`. Actual browser/desktop capture belongs to the
separately permissioned screen-capture boundary. API deployment authentication is
the outer operator-access boundary; worker tool permissions do not grant access to
operator views.

## Screen capture

Every workstation starts a network-isolated 1280×720 Xvfb display as the
non-root worker. The health check fails unless its Unix-domain display socket is
ready. FFmpeg captures that local display directly into a bounded PNG response;
capture bytes are never written to manager logs.

The authenticated manager exposes explicit desktop and browser targets. A
browser capture fails closed unless Chromium is running. Short-lived stream
sessions provide a bounded frame endpoint with a declared frame rate and a
maximum five-minute lifetime. A session is scoped to one workstation, rejects
cross-workstation access, expires automatically, and can be explicitly stopped.
The internal manager token is required for capture, frame, and stop requests just
as it is for lifecycle and file operations.

```text
POST   /workstations/:id/screen/captures
POST   /workstations/:id/screen/streams
GET    /workstations/:id/screen/streams/:streamId/frame
DELETE /workstations/:id/screen/streams/:streamId
```

These are internal control-plane endpoints. Operator-facing delivery must retain
the platform authorization boundary and must never expose the workstation-manager
secret to a browser.

## Verification

The integration suite builds the real Dockerfile and verifies:

- image labels, user, home, working directory, and volume contract;
- UID/GID 1122 at runtime;
- Bash, Node.js, npm, Git, Chromium, FFmpeg, and Codex availability;
- health-check success;
- inability of the worker user to write to the image root;
- absence of the Docker socket;
- workspace ownership and persistence across container replacement;
- canonical standard and media-enabled directory materialization;
- read-only root, zero effective capabilities, no-new-privileges, seccomp, and AppArmor;
- private IPC, network isolation, and absence of host secrets and paths;
- distinct container identities and workspace volumes for separate workers;
- kernel PID cgroup limits and configured CPU, RAM, tmpfs, and shared-memory limits;
- manager preflight and container-side workspace quota enforcement.
- PostgreSQL file provenance, path uniqueness, and worker/task ownership;
- compensation after failed writes and digest verification after reads.
