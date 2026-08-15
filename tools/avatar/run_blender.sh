#!/usr/bin/env bash
set -euo pipefail

REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BLENDER_ROOT="$REPOSITORY_ROOT/.tools/blender-deb/root"
BLENDER_EXECUTABLE="$BLENDER_ROOT/usr/bin/blender"

if [[ ! -x "$BLENDER_EXECUTABLE" ]]; then
  echo "Local Blender is missing. See tools/avatar/README.md." >&2
  exit 1
fi

export LD_LIBRARY_PATH="$BLENDER_ROOT/usr/lib:$BLENDER_ROOT/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export BLENDER_SYSTEM_SCRIPTS="$BLENDER_ROOT/usr/share/blender/scripts"
export BLENDER_SYSTEM_DATAFILES="$BLENDER_ROOT/usr/share/blender/datafiles"
export PYTHONPATH="$BLENDER_ROOT/usr/lib/python3/dist-packages${PYTHONPATH:+:$PYTHONPATH}"
exec "$BLENDER_EXECUTABLE" "$@"
