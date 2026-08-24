#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPOSITORY_ROOT"
ROCKETBOX_COMMIT="0943055db6ec570bcef9f2c8b41c9e5467c808f9"
ROCKETBOX_ROOT="$REPOSITORY_ROOT/.tools/rocketbox-repo"
BUILD_OUTPUT="$REPOSITORY_ROOT/assets/avatars/mounir/base/mounir-polo.glb"
BUILD_BLEND="$REPOSITORY_ROOT/assets/avatars/mounir/blender/mounir-polo.blend"
BUILD_REPORT="$REPOSITORY_ROOT/assets/avatars/mounir/source/rocketbox/build-report.json"

SOURCE_FILES=(
  LICENSE.md
  Assets/Avatars/Adults/Male_Adult_16/Export/Male_Adult_16_facial.fbx
  Assets/Avatars/Adults/Male_Adult_16/Textures/m019_body_color.tga
  Assets/Avatars/Adults/Male_Adult_16/Textures/m019_body_normal.tga
  Assets/Avatars/Adults/Male_Adult_16/Textures/m019_head_color.tga
  Assets/Avatars/Adults/Male_Adult_16/Textures/m019_head_normal.tga
  Assets/Animations/all_animations_max_motextr_static/m_idle_neutral_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_listen_neutral_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_thoughtful_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_talk_neutral_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_presentation_right_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_listen_accept_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_gestic_listen_deny_01.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_cheer_03.max.fbx
  Assets/Animations/all_animations_max_motextr_static/m_sit_chair_idle_neutral_01.max.fbx
  Assets/Animations/all_animations_max_motextr_xy/m_walk_neutral.max.fbx
  Assets/Animations/all_animations_max_motextr_xyz/m_sit_down_chair_01.max.fbx
  Assets/Animations/all_animations_max_motextr_xyz/m_sit_stand_up_chair_01.max.fbx
)

if [[ ! -d "$ROCKETBOX_ROOT/.git" ]]; then
  mkdir -p "$ROCKETBOX_ROOT"
  git -C "$ROCKETBOX_ROOT" init
  git -C "$ROCKETBOX_ROOT" remote add origin https://github.com/microsoft/Microsoft-Rocketbox.git
  git -C "$ROCKETBOX_ROOT" sparse-checkout init --no-cone
  git -C "$ROCKETBOX_ROOT" sparse-checkout set "${SOURCE_FILES[@]/#//}"
  git -C "$ROCKETBOX_ROOT" fetch --depth=1 origin "$ROCKETBOX_COMMIT"
  git -C "$ROCKETBOX_ROOT" checkout --detach FETCH_HEAD
else
  if [[ "$(git -C "$ROCKETBOX_ROOT" rev-parse HEAD)" != "$ROCKETBOX_COMMIT" ]]; then
    echo "RocketBox cache is not at the pinned commit: $ROCKETBOX_ROOT" >&2
    exit 1
  fi
  git -C "$ROCKETBOX_ROOT" sparse-checkout set "${SOURCE_FILES[@]/#//}"
fi

sha256sum --check "$REPOSITORY_ROOT/assets/avatars/mounir/source/rocketbox/SHA256SUMS"

"$REPOSITORY_ROOT/tools/avatar/run_blender.sh" --background --python \
  "$REPOSITORY_ROOT/tools/avatar/build_realistic_mounir.py" -- \
  --source-root "$ROCKETBOX_ROOT" \
  --blend "$BUILD_BLEND" \
  --output "$BUILD_OUTPUT" \
  --report "$BUILD_REPORT"

mkdir -p "$REPOSITORY_ROOT/assets/avatars/mounir/outfits/polo"
cp "$BUILD_OUTPUT" "$REPOSITORY_ROOT/assets/avatars/mounir/outfits/polo/avatar.glb"
cp "$BUILD_OUTPUT" "$REPOSITORY_ROOT/assets/avatars/mounir/runtime/mounir.glb"

npm run avatar:validate:mounir
