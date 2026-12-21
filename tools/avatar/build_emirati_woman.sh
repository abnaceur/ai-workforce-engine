#!/usr/bin/env bash
set -euo pipefail
REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESIGN_ROOT="$REPOSITORY_ROOT/assets/avatars/emirati-woman/source/design"
mkdir -p "$DESIGN_ROOT"
convert \
  "$REPOSITORY_ROOT/.tools/rocketbox-repo/Assets/Avatars/Adults/Female_Adult_10/Textures/f201_body_color.tga" \
  \( -background none "$DESIGN_ROOT/abaya-gold-trim.svg" \) \
  -compose over -composite \
  "$DESIGN_ROOT/f201_body_color.png"
"$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/build_worker_avatar.sh" \
  emirati-woman black-abaya Female_Adult_10 f201 "Noura — Emirati" \
  "Adult Emirati woman AI worker" \
  "Contemporary flowing black abaya with champagne thread and pearl accents, paired with a black sheila"
