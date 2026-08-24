#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AVATAR_ROOT="$REPOSITORY_ROOT/assets/avatars/kai-1122"
OUTPUT="$AVATAR_ROOT/outfits/navy-1122-hoodie/avatar.glb"
REPORT="$AVATAR_ROOT/source/rocketbox/build-report.json"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_asian_1122.py" -- \
  --source-root "$REPOSITORY_ROOT/.tools/rocketbox-repo" \
  --blend "$AVATAR_ROOT/blender/kai-1122.blend" \
  --output "${OUTPUT%.glb}.next.glb" --report "${REPORT%.json}.next.json"
test -s "${OUTPUT%.glb}.next.glb"
test -s "${REPORT%.json}.next.json"
mv "${OUTPUT%.glb}.next.glb" "$OUTPUT"
mv "${REPORT%.json}.next.json" "$REPORT"
"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/render_validation.py" -- \
  --glb "$OUTPUT" --output "$AVATAR_ROOT/previews" --only front
cp "$AVATAR_ROOT/previews/front.png" "$AVATAR_ROOT/thumbnail/kai-1122.png"
