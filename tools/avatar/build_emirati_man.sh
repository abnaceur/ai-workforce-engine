#!/usr/bin/env bash
set -euo pipefail
REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESIGN_ROOT="$REPOSITORY_ROOT/assets/avatars/emirati-man/source/design"
mkdir -p "$DESIGN_ROOT"
convert \
  "$REPOSITORY_ROOT/.tools/rocketbox-repo/Assets/Avatars/Adults/Male_Adult_21/Textures/m251_keffiyeh_color.tga" \
  -colorspace Gray -level 15%,45% -colorspace sRGB \
  "$DESIGN_ROOT/m251_keffiyeh_color.png"
"$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/build_worker_avatar.sh" \
  emirati-man white-kandura-ghutra Male_Adult_21 m251 "Rashid — Emirati" \
  "Adult Emirati man with a neatly groomed beard" \
  "Traditional white kandura with a white ghutra and black agal"
