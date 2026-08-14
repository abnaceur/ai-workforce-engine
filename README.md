# 1122 AI Workforce Engine

Phase 1 is a reusable, zero-AI 3D character runtime. Worker identity, avatar commands, runtime behavior, and Three.js rendering remain independent.

## Run Mounir V0

```bash
npm install
npm run dev
```

Open:

- `http://localhost:1122/avatar-lab/mounir` — Mounir controls and acceptance sequence;
- `http://localhost:1122/avatar-lab/validator` — local GLB compatibility inspection.

The lab exposes semantic state, gesture, gaze, and camera controls through `AvatarController`. No Codex, agent, TTS, speech, meeting, or worker connection is present.

## Packages

- `@1122/avatar-protocol` — commands, events, manifest schema, and shared types.
- `@1122/avatar-core` — controller, state machine, registry, capability types, and adapter contract.
- `@1122/avatar-three` — GLB loading, Quaternius skeleton adaptation, `AnimationMixer`, crossfades, gaze, clothing layer, camera, and validation.
- `@1122/avatar-react` — reusable `<Avatar avatarId="mounir" />`, `<AvatarCanvas />`, and `<AvatarRuntime worker={worker} />` components.
- `@1122/avatar-lab` — manual development and acceptance-test interface.

## Mounir asset

`assets/avatars/mounir/production/mounir-v0.glb` is generated from the official CC0 Quaternius Standard downloads preserved under `source/quaternius/original/`. It is approximately 5.3 MB, normalized to roughly 1.80 m, and embeds only four source clips whose names were verified in the archive.

Rebuild it without changing the original downloads:

```bash
npm run assets:mounir
```

The current V0 professional clothing is a non-destructive, bone-attached runtime layer informed by `design/mounir.png`. The free Standard pack does not include an editable `.blend`; the Blender source directory records that limitation and is ready for a future licensed source workflow.

## Add another character

Place its assets under `assets/avatars/<id>/`, create a manifest with a model path and skeleton mapping, then render `<Avatar avatarId="<id>" />`. No Mounir-specific application changes are required.

## Verification

```bash
npm test
npm run typecheck
npm run build
```
