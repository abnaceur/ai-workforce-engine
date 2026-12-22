# AI Workforce Engine

An AI teammate can answer a question in chat, join a meeting and appear as a 3D character. The backend keeps the worker’s identity and permissions consistent as the interface changes.

<p align="center">
  <img src="docs/portfolio/workforce.webp" width="552" alt="Three miniature white robots gathered around a blue circular platform.">
</p>

[Local setup](#run-locally) · [Avatar Lab](apps/avatar-lab/) · [Runtime design](docs/agent-runtime.md) · [Full developer guide](DEVELOPMENT.md)

## Follow a worker

1. Start in the [web application](apps/web/) and open a conversation with a worker.
2. Follow the request through the [agent runtime](packages/agent-runtime/) and its [approval rules](docs/approvals.md).
3. Inspect the [avatar bridge](docs/avatar-runtime-bridge.md) to see how an event changes the character’s expression, pose or speaking state.

## Run locally

Use Node.js 20.19 or newer, npm and Docker Compose. The launcher creates local PostgreSQL and Redis services, builds the workspaces and applies the development seed.

```sh
npm ci
npm run dev
```

Open [the workforce application](http://127.0.0.1:4174/) and use the local URLs printed by the launcher for Avatar Lab and the workstation manager. Press `Ctrl+C` to stop the development stack. Keep provider settings in the ignored `.env.development.local` file.

## How the avatar is built

| Package | Responsibility |
| --- | --- |
| [Protocol](packages/avatar-protocol/) | Shared commands, events and character manifests |
| [Core](packages/avatar-core/) | Character state and renderer interfaces |
| [Three.js adapter](packages/avatar-three/) | GLB assets, animation blending and skeleton mapping |
| [React components](packages/avatar-react/) | Reusable views for the application and lab |

## Verify a change

```sh
npm run typecheck
npm test
npm run avatar:validate -- mounir
npm run build
```

See the [development guide](DEVELOPMENT.md) for asset generation, visual checks, meeting integrations and service controls. The [current state](docs/current-state.md) covers implementation limits.
