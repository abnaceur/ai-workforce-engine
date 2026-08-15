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

## Current boundary

Feature 14 supplies the production image, non-root runtime contract, health check, persistent volume target, and real-container verification. Feature 15 adds the isolated workstation-manager service and create/start/stop/exec/copy/log operations. Feature 16 adds manager-enforced CPU, memory, disk, process, network, capability, and cross-worker isolation policies. The main API must not mount the Docker socket directly.

## Verification

The integration suite builds the real Dockerfile and verifies:

- image labels, user, home, working directory, and volume contract;
- UID/GID 1122 at runtime;
- Bash, Node.js, npm, Git, Chromium, FFmpeg, and Codex availability;
- health-check success;
- inability of the worker user to write to the image root;
- absence of the Docker socket;
- workspace ownership and persistence across container replacement.
