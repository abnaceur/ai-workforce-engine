# Feature 25 — Mounir Production Avatar Upgrade

## Status

COMPLETE

## Changed

- Preserved the existing avatar protocol, controller, Three.js adapter, skeleton, and animation mixer
- Preserved an untouched reversible Mounir base GLB
- Replaced the incomplete casual outfit with the existing complete MakeHuman
  `toigo_male_suit_3` and `shoes01` CC0 assets
- Recorded source, download, license, and modification provenance
- Added a reproducible Blender import, fit, weight, masking, validation, render, and export pipeline
- Bound the outfit to Mounir's single existing 65-bone armature
- Removed the temporary procedural Three.js clothing overlay
- Registered the derived complete character GLB as Mounir's default outfit
- Added sitting semantics while retaining all existing runtime contracts
- Preserved eight embedded idle, talk, interaction, walk, and sitting clips
- Added strict wardrobe parsing and inactive/traversal-shaped asset rejection
- Added 33 static, animation, gesture, and extreme-pose validation renders

## Tests added

- Active licensed wardrobe resolution
- Empty wardrobe compatibility
- Inactive and traversal-shaped outfit rejection
- Production GLB readability and repository containment
- Exact default outfit and license provenance
- Required garment nodes and single canonical skin
- Manifest skeleton and semantic animation mappings
- Finite transform/weight, texture, triangle, material, and model-size validation
- Idle, walk, think, speak, present, agree, success, sit, and arms-raised rendering
- Front, back, side, three-quarter, upper-body, and sitting visual regression
- Avatar Lab semantic-control E2E regression

## Validation

```text
npm run lint                   PASS
npm run typecheck              PASS
npm run avatar:build:mounir    PASS (licensed source to GLB and 33 renders)
npm run avatar:validate:mounir PASS (30,075 triangles; 15.37 MB; 8 clips)
npm run avatar:visual          PASS (14 deterministic baselines)
npm test                       PASS (48 files; 201 tests)
npm run test:integration       PASS (28 files; 86 tests)
npm run build                  PASS (all workspaces; business GLB bundled)
npm run test:e2e               PASS (9 Chromium tests)
manual pose review             PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
