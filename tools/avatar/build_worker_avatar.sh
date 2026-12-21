#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 7 ]]; then
  echo "usage: $0 AVATAR_ID OUTFIT_ID SOURCE TEXTURE_PREFIX DISPLAY_NAME APPEARANCE OUTFIT" >&2
  exit 2
fi

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AVATAR_ID="$1"
OUTFIT_ID="$2"
SOURCE="$3"
TEXTURE_PREFIX="$4"
DISPLAY_NAME="$5"
APPEARANCE="$6"
OUTFIT="$7"
AVATAR_ROOT="$REPOSITORY_ROOT/assets/avatars/$AVATAR_ID"
OUTPUT="$AVATAR_ROOT/outfits/$OUTFIT_ID/avatar.glb"
REPORT="$AVATAR_ROOT/source/rocketbox/build-report.json"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_rocketbox_worker.py" -- \
  --source-root "$REPOSITORY_ROOT/.tools/rocketbox-repo" \
  --source "$SOURCE" --texture-prefix "$TEXTURE_PREFIX" \
  --avatar-id "$AVATAR_ID" --display-name "$DISPLAY_NAME" \
  --appearance "$APPEARANCE" --outfit "$OUTFIT" \
  --blend "$AVATAR_ROOT/blender/$AVATAR_ID.blend" \
  --output "${OUTPUT%.glb}.next.glb" --report "${REPORT%.json}.next.json"

test -s "${OUTPUT%.glb}.next.glb"
test -s "${REPORT%.json}.next.json"
mv "${OUTPUT%.glb}.next.glb" "$OUTPUT"
mv "${REPORT%.json}.next.json" "$REPORT"
"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/render_validation.py" -- \
  --glb "$OUTPUT" --output "$AVATAR_ROOT/previews" --only front
mkdir -p "$AVATAR_ROOT/thumbnail"
cp "$AVATAR_ROOT/previews/front.png" "$AVATAR_ROOT/thumbnail/$AVATAR_ID.png"
