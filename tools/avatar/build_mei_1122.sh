#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AVATAR_ROOT="$REPOSITORY_ROOT/assets/avatars/mei-1122"
DESIGN_ROOT="$AVATAR_ROOT/source/design"
OUTPUT="$AVATAR_ROOT/outfits/black-1122-tshirt/avatar.glb"
REPORT="$AVATAR_ROOT/source/rocketbox/build-report.json"

mkdir -p "$DESIGN_ROOT"
# Preserve the photographed wrinkles and cloth grain from the MIT-licensed
# RocketBox shirt while tailoring its central garment panel to 1122 black.
convert \
  "$REPOSITORY_ROOT/.tools/rocketbox-repo/Assets/Avatars/Adults/Female_Adult_08/Textures/f008_body_color.tga" \
  \( +clone -crop 650x1600+699+0 +repage -colorspace sRGB \
    -evaluate multiply 0.28 -fill '#101722' -colorize 22% \) \
  -geometry +699+0 -compose over -composite \
  "$DESIGN_ROOT/f008_body_color.png"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_mei_1122.py" -- \
  --source-root "$REPOSITORY_ROOT/.tools/rocketbox-repo" \
  --source Female_Adult_08 --texture-prefix f008 \
  --avatar-id mei-1122 --display-name "Mei 1122" \
  --appearance "Young Chinese woman AI worker with long dark hair" \
  --outfit "Texture-authored black 1122 polo with modeled collar and chest logo" \
  --blend "$AVATAR_ROOT/blender/mei-1122.blend" \
  --output "${OUTPUT%.glb}.next.glb" --report "${REPORT%.json}.next.json"

test -s "${OUTPUT%.glb}.next.glb"
test -s "${REPORT%.json}.next.json"
mv "${OUTPUT%.glb}.next.glb" "$OUTPUT"
mv "${REPORT%.json}.next.json" "$REPORT"
"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/render_validation.py" -- \
  --glb "$OUTPUT" --output "$AVATAR_ROOT/previews" --only front
cp "$AVATAR_ROOT/previews/front.png" "$AVATAR_ROOT/thumbnail/mei-1122.png"
