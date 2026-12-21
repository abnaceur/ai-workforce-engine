# 1122 AI Workforce Engine

AI teammates with a persistent identity across chat, video meetings and 3D scenes.

<p align="center">
  <img src="docs/portfolio/workforce.webp" width="552" alt="Three miniature white robots gathered around a blue circular platform.">
</p>

Follow the same worker from a chat thread into a meeting. Its identity stays with the backend, while a separate runtime decides how the avatar speaks and moves.

The [agent runtime](docs/agent-runtime.md), [avatar bridge](docs/avatar-runtime-bridge.md) and [approval flow](docs/approvals.md) describe where those decisions happen.

`TypeScript` · `Three.js` · `LiveKit` · `PostgreSQL` · `Redis`

[Development setup](#run-the-development-ecosystem) · [Packages](#packages)

## Project notes

The engine includes a reusable workforce backend, browser applications, meeting integrations, and a renderer-independent 3D avatar runtime. Worker identity, avatar commands, runtime behavior, and Three.js rendering remain independent.

## Run the development ecosystem

```bash
npm ci
npm run dev
```

The launcher prepares isolated PostgreSQL and Redis containers, builds all
workspaces, applies migrations and idempotent seed data, then supervises the
API/realtime gateway, workforce web UI, Avatar Lab, workstation manager, and
TypeScript watch compiler. Ctrl-C stops the applications and infrastructure.

Default endpoints:

- `http://127.0.0.1:4174/` — workforce application;
- `http://127.0.0.1:3000/` — API and realtime gateway;
- `http://127.0.0.1:1122/avatar-lab/mounir` — Mounir Avatar Lab;
- `http://127.0.0.1:1122/avatar-lab/validator` — GLB validator;
- `http://127.0.0.1:1126/` — workstation manager.

Lifecycle commands:

```bash
npm run dev:setup
npm run dev:status
npm run dev:logs
npm run dev:stop
```

Port, external-infrastructure, seed, and build overrides are documented in
[Development](docs/development.md). Local environment overrides belong in the
ignored `.env.development.local` file.

Prepare and open the live Mounir digital-marketing worker after the ecosystem
starts:

```bash
docker build --tag 1122/worker-workstation:0.1.0 docker/workstation
npm run worker:prepare:mounir
```

The command is idempotent and prints the worker URL plus Mounir's persisted
status update. On that page, **Ask Mounir for an update** drives the 3D avatar's
speaking/lip-sync state and interruptible, continuous LiveKit voice output.

Worker questions are answered by Codex behind the persisted chat interface. Check login and the
fast chat model at `/?view=settings`. Connected standalone agents can publish latest updates and a
predefined task catalog; setup and end-to-end checks are in
[Codex chat and connected agent APIs](docs/codex-chat-and-agent-integration.md).

## Packages

- `@1122/avatar-protocol` — commands, events, manifest schema, and shared types.
- `@1122/avatar-core` — controller, state machine, registry, capability types, and adapter contract.
- `@1122/avatar-three` — GLB loading, humanoid skeleton adaptation, `AnimationMixer`, crossfades, facial animation, gaze, camera, and validation.
- `@1122/avatar-react` — reusable `<Avatar avatarId="mounir" />`, `<AvatarCanvas />`, and `<AvatarRuntime worker={worker} />` components.
- `@1122/avatar-lab` — manual development and acceptance-test interface.

## Mounir asset

`assets/avatars/mounir/base/mounir-polo.glb` is the production character,
built from Microsoft's MIT-licensed RocketBox `Male_Adult_16_facial` human in
a navy polo with a raised white 1122 chest logo, jeans, and trainers. It includes
a full body and finger rig, modeled polo details, 12 captured motion clips, 15
speech visemes, and all 52 ARKit facial shapes. The build pins the upstream
commit and verifies every selected source file by SHA-256.

Rebuild and validate the 1122 polo outfit with:

```bash
npm run avatar:build:mounir
npm run avatar:validate:mounir
npm run avatar:test:mounir
```

The prior Quaternius/MakeHuman character remains available as a reversible
legacy pipeline through `npm run avatar:build:mounir:legacy`.

## Add another character

Place its assets under `assets/avatars/<id>/`, create a manifest with a model path and skeleton mapping, then render `<Avatar avatarId="<id>" />`. No Mounir-specific application changes are required.

## Verification

```bash
npm test
npm run avatar:validate -- mounir
npm run avatar:visual
npm run typecheck
npm run build
```
