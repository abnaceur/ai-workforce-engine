#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE="$REPOSITORY_ROOT/assets/avatars/mounir/outfits/casual/avatar.glb"
OUTPUT="$REPOSITORY_ROOT/assets/avatars/mounir/outfits/black-tshirt/avatar.glb"
BLEND="$REPOSITORY_ROOT/assets/avatars/mounir/blender/mounir-black-tshirt.blend"
REPORT="$REPOSITORY_ROOT/assets/avatars/mounir/source/rocketbox/black-tshirt-build-report.json"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_black_tshirt.py" -- \
  --source "$SOURCE" \
  --blend "$BLEND" \
  --output "$OUTPUT" \
  --report "$REPORT"

cd "$REPOSITORY_ROOT"
npm run avatar:validate:mounir
