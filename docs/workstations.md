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

The profile's approved tools describe what may be exposed inside that workstation. They do not grant engine permissions: the deny-by-default permission system remains authoritative for each tool call.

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

Create applies validated CPU, RAM, and PID limits and only resolves images from the manager's configured profile registry. Exec uses argument arrays, the non-root worker identity, a `/workspace` cwd boundary, bounded time/output, and a fixed timeout wrapper. Secret-bearing environment variable names are rejected. File reads and writes are size-limited, constrained to `/workspace`, and reject symlink escapes. Log reads are tail- and byte-bounded.

Destroy removes the container and its managed volume by default. `retainWorkspace=true` explicitly preserves the volume.

## Current boundary

Features 14–15 supply the production image and dedicated lifecycle manager. Feature 16 further strengthens CPU, memory, disk, process, network, filesystem, Linux-capability, and cross-worker isolation policies. The main API must never mount the Docker socket directly.

## Verification

The integration suite builds the real Dockerfile and verifies:

- image labels, user, home, working directory, and volume contract;
- UID/GID 1122 at runtime;
- Bash, Node.js, npm, Git, Chromium, FFmpeg, and Codex availability;
- health-check success;
- inability of the worker user to write to the image root;
- absence of the Docker socket;
- workspace ownership and persistence across container replacement.
