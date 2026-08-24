# Mounir realistic avatar pipeline

The production pipeline packages Microsoft RocketBox's MIT-licensed
`Male_Adult_16_facial` human as Mounir, with a fair complexion, black 1122
T-shirt, jeans, and trainers. It retains the authored character geometry,
full finger rig, 15 visemes, 52 ARKit facial shapes, and motion-captured body
animation. The offline build normalizes runtime names/materials, assigns the
source T-shirt faces to a black fabric material and adds raised white 1122
chest-logo geometry without replacing the existing garment.

The repository-local Blender 4.0.2 executable lives under the ignored
`.tools/blender-deb/` directory. Confirm it with:

```bash
tools/avatar/run_blender.sh --background --version
```

## Reproducible commands

```bash
npm run avatar:build:mounir
npm run avatar:build:mounir:black-tshirt
npm run avatar:validate:mounir
npm run avatar:test:mounir
npm run avatar:preview:mounir
```

`avatar:build:mounir` checks out only the required files from a pinned RocketBox
commit into the ignored `.tools` cache, verifies every input hash, exports the
realistic GLB, copies identical runtime artifacts, and invokes the asset
validator.

`avatar:build:mounir:black-tshirt` derives the production black branded T-shirt
from the existing MIT-licensed casual GLB. The editable result is written to
`assets/avatars/mounir/blender/mounir-black-tshirt.blend`.

The prior Quaternius character with the adapted MakeHuman suit remains
rebuildable with `npm run avatar:build:mounir:legacy`.

The legacy clothing stages are separated by responsibility:

1. `inspect_clothing.py` inspects authored connected regions;
2. `fit_clothing.py` exposes proportional fitting helpers;
3. `transfer_weights.py` exposes canonical weight transfer;
4. `optimize_avatar.py` exposes reversible derived-body masking;
5. `validate_avatar.py` exposes in-scene structural validation;
6. `export_glb.py` exposes the canonical export entry point;
7. `build_mounir.py` orchestrates import, fit, weighting, save, and export;
8. `render_validation.py` produces standard, required-animation, and extreme
   pose evidence.

The realistic editable build is written to
`assets/avatars/mounir/blender/mounir-polo.blend` and its canonical output is
`assets/avatars/mounir/base/mounir-polo.glb`.

The legacy editable clothing build is written to
`assets/clothing/mounir-business-suit/working/`. The canonical optimized output
is `assets/clothing/mounir-business-suit/optimized/mounir-suit.glb` and is copied
unchanged into Mounir's outfit and runtime directories.
