#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROCKETBOX_ROOT="$REPOSITORY_ROOT/.tools/rocketbox-repo"
AVATAR_ROOT="$REPOSITORY_ROOT/assets/avatars/mrh-raouf"
OUTPUT="$AVATAR_ROOT/outfits/black-embroidered/avatar.glb"
BLEND="$AVATAR_ROOT/blender/mrh-raouf.blend"
REPORT="$AVATAR_ROOT/source/rocketbox/build-report.json"
NEXT_OUTPUT="${OUTPUT%.glb}.next.glb"
NEXT_REPORT="${REPORT%.json}.next.json"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_mrh_raouf.py" -- \
  --source-root "$ROCKETBOX_ROOT" \
  --blend "$BLEND" \
  --output "$NEXT_OUTPUT" \
  --report "$NEXT_REPORT"

if [[ ! -s "$NEXT_OUTPUT" || ! -s "$NEXT_REPORT" ]]; then
  echo "MrH — Raouf avatar build did not produce a GLB" >&2
  exit 1
fi
mv "$NEXT_OUTPUT" "$OUTPUT"
mv "$NEXT_REPORT" "$REPORT"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/render_validation.py" -- \
  --glb "$OUTPUT" \
  --output "$AVATAR_ROOT/previews"

mkdir -p "$AVATAR_ROOT/thumbnail"
cp "$AVATAR_ROOT/previews/front.png" "$AVATAR_ROOT/thumbnail/mrh-raouf.png"
