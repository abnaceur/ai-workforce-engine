#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROCKETBOX_ROOT="$REPOSITORY_ROOT/.tools/rocketbox-repo"
OUTPUT="$REPOSITORY_ROOT/assets/avatars/mounir/outfits/white-thobe/avatar.glb"
BLEND="$REPOSITORY_ROOT/assets/avatars/mounir/blender/moneer-white-thobe.blend"
REPORT="$REPOSITORY_ROOT/assets/avatars/mounir/source/rocketbox/moneer-build-report.json"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_moneer.py" -- \
  --source-root "$ROCKETBOX_ROOT" \
  --blend "$BLEND" \
  --output "$OUTPUT" \
  --report "$REPORT"

if [[ ! -s "$OUTPUT" ]]; then
  echo "Moneer avatar build did not produce a GLB" >&2
  exit 1
fi

cp "$OUTPUT" "$REPOSITORY_ROOT/assets/avatars/mounir/runtime/mounir.glb"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/render_validation.py" -- \
  --glb "$OUTPUT" \
  --output "$REPOSITORY_ROOT/assets/avatars/mounir/previews"

cp "$REPOSITORY_ROOT/assets/avatars/mounir/previews/front.png" \
  "$REPOSITORY_ROOT/assets/avatars/mounir/thumbnail/moneer.png"
