# Feature 25 — Mounir Production Avatar Upgrade

## Status

COMPLETE

## Changed

- Preserved the existing avatar protocol, controller, Three.js adapter, skeleton, and animation mixer
- Preserved an untouched reversible Mounir base GLB
- Selected existing MakeHuman `male_casualsuit06` and `shoes01` CC0 geometry
- Recorded source, download, license, and modification provenance
- Added a reproducible Blender import, fit, weight, masking, validation, render, and export pipeline
- Bound the outfit to Mounir's single existing 65-bone armature
- Removed the temporary procedural Three.js clothing overlay
- Registered the derived complete character GLB as Mounir's default outfit
- Added sitting semantics while retaining all existing runtime contracts
- Preserved eight embedded idle, talk, interaction, walk, and sitting clips
- Added strict wardrobe parsing and inactive/traversal-shaped asset rejection
- Added deterministic visual baselines for 14 identity, camera, and pose views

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
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (23 files, 99 tests)
npm run test:integration       PASS (13 files, 58 tests; production GLB and licenses included)
npm run build                  PASS (27 workspaces; active 12.23 MiB outfit copied)
npm run test:e2e               PASS (2 Chromium tests)
npm run avatar:validate        PASS (15 structural/asset checks)
npm run avatar:visual          PASS (14 deterministic views)
manual contact-sheet review    PASS
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
