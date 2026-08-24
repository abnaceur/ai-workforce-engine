#!/usr/bin/env bash
set -euo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repository_root"

tools/avatar/run_blender.sh --background --python tools/avatar/build_mounir.py -- \
  --base assets/avatars/mounir/base/mounir-base.glb \
  --suit-source assets/clothing/mounir-business-suit/source/original-suit/suit3.obj \
  --suit toigo_male_suit_3 \
  --shoe-source assets/clothing/mounir-business-suit/source/original-shoes/shoes01.obj \
  --shoe shoes01 \
  --blend assets/clothing/mounir-business-suit/working/mounir-suit-fitted.blend \
  --output assets/clothing/mounir-business-suit/optimized/mounir-suit.glb \
  --report assets/clothing/mounir-business-suit/metadata/build-report.json

cp assets/clothing/mounir-business-suit/optimized/mounir-suit.glb \
  assets/avatars/mounir/outfits/business/suit.glb
cp assets/clothing/mounir-business-suit/optimized/mounir-suit.glb \
  assets/avatars/mounir/runtime/mounir.glb

tools/avatar/run_blender.sh --background --python tools/avatar/render_validation.py -- \
  --glb assets/avatars/mounir/runtime/mounir.glb \
  --output assets/avatars/mounir/previews

cp assets/avatars/mounir/previews/front.png \
  assets/clothing/mounir-business-suit/previews/front.png
cp assets/avatars/mounir/previews/back.png \
  assets/clothing/mounir-business-suit/previews/back.png
cp assets/avatars/mounir/previews/left.png \
  assets/clothing/mounir-business-suit/previews/side.png
cp assets/avatars/mounir/previews/presentation.png \
  assets/clothing/mounir-business-suit/previews/animation-test.png

npm run avatar:validate:mounir
