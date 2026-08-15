#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_root="$(cd "$script_dir/../.." && pwd)"
baseline_dir="$repository_root/tests/avatar/baselines/mounir"
current_dir="$repository_root/test-results/avatar/current/mounir"

mkdir -p "$current_dir"
"$script_dir/run_blender.sh" --background --python "$script_dir/render_validation.py" -- \
  --glb "$repository_root/assets/avatars/mounir/production/mounir-formal-suit-01.glb" \
  --output "$current_dir" >/dev/null

failed=0
for baseline in "$baseline_dir"/*.png; do
  filename="$(basename "$baseline")"
  current="$current_dir/$filename"
  difference="$(compare -metric AE -fuzz 1% "$baseline" "$current" null: 2>&1 || true)"
  if [[ "$difference" != "0" ]]; then
    printf '✗ %s — %s changed pixels\n' "$filename" "$difference"
    failed=1
  else
    printf '✓ %s\n' "$filename"
  fi
done

if [[ "$failed" -ne 0 ]]; then
  printf '\nMOUNIR VISUAL REGRESSION: FAIL\n'
  exit 1
fi
printf '\nMOUNIR VISUAL REGRESSION: PASS\n'
