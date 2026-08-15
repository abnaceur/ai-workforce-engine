# 1122 AI Workforce Engine

Phase 1 is a reusable, zero-AI 3D character runtime. Worker identity, avatar commands, runtime behavior, and Three.js rendering remain independent.

## Run Mounir V0

```bash
npm install
npm run dev
```

The development server defaults to `127.0.0.1:1122`. Override it when needed:

```bash
AVATAR_LAB_HOST=0.0.0.0 AVATAR_LAB_PORT=3000 npm run dev
```

Open:

- `http://localhost:1122/avatar-lab/mounir` — Mounir controls and acceptance sequence;
- `http://localhost:1122/avatar-lab/validator` — local GLB compatibility inspection.

The lab exposes semantic state, gesture, gaze, and camera controls through `AvatarController`. No Codex, agent, TTS, speech, meeting, or worker connection is present.

## Packages

- `@1122/avatar-protocol` — commands, events, manifest schema, and shared types.
- `@1122/avatar-core` — controller, state machine, registry, capability types, and adapter contract.
- `@1122/avatar-three` — GLB loading, Quaternius skeleton adaptation, `AnimationMixer`, crossfades, gaze, camera, and validation.
- `@1122/avatar-react` — reusable `<Avatar avatarId="mounir" />`, `<AvatarCanvas />`, and `<AvatarRuntime worker={worker} />` components.
- `@1122/avatar-lab` — manual development and acceptance-test interface.

## Mounir asset

`assets/avatars/mounir/base/mounir-base.glb` is generated from the official CC0 Quaternius Standard downloads preserved under `source/quaternius/original/`. It is normalized to roughly 1.80 m, includes Quaternius' rigged parted hair and beard, and embeds eight verified production clips, including sitting.

Rebuild it without changing the original downloads:

```bash
npm run assets:mounir
```

Mounir's default wardrobe loads `production/mounir-formal-suit-01.glb`, derived from the existing CC0 MakeHuman `male_casualsuit06` shirt/trouser geometry and `shoes01` footwear. The offline pipeline fits and binds those assets to the preserved Quaternius skeleton; it does not model replacement clothing. License records live under `assets/licenses/`, while `base/mounir-base.glb` remains the untouched reversible character source.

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
