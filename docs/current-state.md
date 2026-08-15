# Current State

This document records the repository baseline inspected on 2026-08-15 before workforce-engine development began. The implementation in the repository is the source of truth.

## Repository shape

The project is an npm and TypeScript monorepo using npm workspaces and TypeScript project references. It currently contains one application and four reusable packages:

| Workspace               | Current responsibility                                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@1122/avatar-protocol` | Shared avatar states, gestures, emotions, camera modes, commands, events, manifest types, and manifest validation.                                                               |
| `@1122/avatar-core`     | Renderer-independent avatar controller, state machine, registry, capabilities, and adapter contract.                                                                             |
| `@1122/avatar-three`    | Three.js GLB loading and validation, humanoid skeleton adaptation, animation mixing and crossfades, semantic gestures, gaze, cameras, and Mounir's replaceable appearance layer. |
| `@1122/avatar-react`    | React components that connect worker-shaped identity data to the renderer-independent avatar controller and Three.js adapter.                                                    |
| `@1122/avatar-lab`      | Vite application for manually operating Mounir and validating local GLB files.                                                                                                   |

There are no backend services, persistence services, infrastructure definitions, or workforce domain packages yet.

## Implemented avatar capabilities

The existing Phase 1 implementation provides:

- a versioned avatar manifest and normalized humanoid bone map;
- GLB loading through Three.js;
- skinned-mesh, skeleton, animation, face, and viseme validation;
- an `AnimationMixer` runtime with semantic clip mapping and crossfades;
- renderer-independent state, emotion, gesture, gaze, viseme, and camera commands;
- typed avatar lifecycle and runtime events;
- React mounting and cleanup through `AvatarRuntime`;
- Mounir V0 and the Avatar Lab control/acceptance interface;
- an in-browser local GLB validator;
- procedural development support in `@1122/avatar-three`.

These packages are established baseline architecture and must be extended rather than replaced unless a failing test proves a change is necessary.

## Mounir V0 asset

The active manifest is `assets/avatars/mounir/manifest.json`. It references `assets/avatars/mounir/production/mounir-v0.glb`, uses the `1122-humanoid-v1` rig contract with the Quaternius adapter, and maps four embedded source animations to avatar states and semantic gestures.

The manifest currently declares body, humanoid rig, animation, gesture, and head-tracking support. Eye tracking, facial expressions, visemes, and speech are explicitly unavailable. Source and license records identify the Quaternius base assets as CC0-1.0. The current professional appearance remains a replaceable runtime layer; the production clothing upgrade described in Feature 25 is not complete.

## Existing tests and gates

At inspection time the repository had two Vitest files with four passing unit tests. They cover avatar manifest validation and renderer-independent controller behavior. TypeScript uses strict project references, and every existing workspace builds.

The pre-Feature-01 baseline commands passed:

```text
npm test          2 files, 4 tests passed
npm run typecheck passed
npm run build     passed
```

The baseline did not provide linting, formatting, separate integration tests, browser E2E tests, a unified `verify` command, or continuous integration.

## Deliberately absent capabilities

No production implementation currently exists for:

- worker, domain, skill, tool, permission, or task management;
- AI reasoning or a Codex runtime adapter;
- PostgreSQL, Redis, object storage, migrations, or durable queues;
- worker memory, knowledge bases, or conversation persistence;
- dedicated Docker workstations or workstation management;
- authentication, API services, audit logging, or observability;
- realtime worker/task event delivery;
- text chat, STT, TTS, voice conversation, or lip sync;
- scheduling, approvals, notifications, or autonomous execution;
- meeting providers, meeting audio/video, screen sharing, or notes;
- workforce dashboard, worker detail pages, or creation workflows;
- deployment, backup, recovery, security, performance, or failure-injection suites.

The small `WorkerDefinition` type in `@1122/avatar-protocol` only supplies identity data to avatar rendering. It is not the workforce domain model specified for later features and must not become the coupling point for worker business logic.

## Architectural constraints for subsequent work

1. Keep worker and avatar domains independent. A worker may reference an avatar, but avatar code must not contain digital-marketing behavior.
2. Keep business logic independent of Three.js, WebSocket, Codex, and external-provider transports by using stable contracts and events.
3. Preserve the existing package boundaries and Mounir asset pipeline.
4. Add one production capability at a time and retain all existing avatar tests as regression gates.
5. Do not describe mocks, procedural assets, or browser simulations as completed production integrations.
