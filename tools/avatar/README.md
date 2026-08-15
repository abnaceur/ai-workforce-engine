# Mounir clothing pipeline

These scripts adapt imported garment geometry to Mounir. They do not generate clothing geometry. The current default outfit is rebuilt by the production command below.

The local toolchain uses Blender 4.0.2 extracted from Ubuntu 24.04 packages under `.tools/blender-deb/`. It is not installed system-wide and `.tools/` is Git-ignored.

Run Blender through:

```bash
tools/avatar/run_blender.sh --background --version
```

The pipeline stages are:

1. `import_clothing.py` — import Mounir and the selected existing OBJ garment;
2. `fit_clothing.py` — apply only transforms and proportional fit adjustments;
3. `transfer_weights.py` — bind the imported mesh to Mounir's existing armature;
4. `optimize_mesh.py` — clean imported topology and runtime materials;
5. `validate_clothing.py` — enforce skeleton, mesh, transform and budget checks;
6. `export_mounir.py` — export the adapted garment and character as glTF/GLB.

`evaluate_candidates.py` creates neutral-pose comparison renders before a source asset is selected.

The reproducible production command is:

```bash
tools/avatar/run_blender.sh --background --python tools/avatar/build_outfit.py -- \
  --base assets/avatars/mounir/base/mounir-base.glb \
  --archive assets/avatars/mounir/source/makehuman/original/makehuman_system_assets_cc0.zip \
  --candidate male_casualsuit06 \
  --shoe-archive assets/avatars/mounir/source/makehuman/original/makehuman_system_assets_cc0.zip \
  --shoe shoes01 \
  --blend assets/avatars/mounir/blender/mounir-formal-suit-01.blend \
  --output assets/avatars/mounir/production/mounir-formal-suit-01.glb \
  --report test-results/avatar/mounir-outfit-build.json
```

Render the active production outfit regression poses and validate the GLB with:

```bash
tools/avatar/run_blender.sh --background --python tools/avatar/render_validation.py -- \
  --glb assets/avatars/mounir/production/mounir-formal-suit-01.glb \
  --output tests/avatar/baselines/mounir
npm run avatar:validate -- mounir
```
