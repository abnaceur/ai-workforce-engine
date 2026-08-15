#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_root="$(cd "$script_dir/.." && pwd)"
avatar_lab_host="${AVATAR_LAB_HOST:-127.0.0.1}"
avatar_lab_port="${AVATAR_LAB_PORT:-1122}"

cd "$repository_root"

if [[ ! -d node_modules ]]; then
  printf 'Dependencies are not installed. Run `npm install` first.\n' >&2
  exit 1
fi

printf 'Starting 1122 Avatar Lab at http://%s:%s/avatar-lab/mounir\n' \
  "$avatar_lab_host" "$avatar_lab_port"

exec npm run dev --workspace @1122/avatar-lab -- \
  --host "$avatar_lab_host" \
  --port "$avatar_lab_port" \
  "$@"
