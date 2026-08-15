#!/bin/sh
set -eu

test "$(id -u)" = "1122"
test "$(id -g)" = "1122"
test "${HOME}" = "/home/worker"
test "${WORKSPACE}" = "/workspace"
test -r "${HOME}"
test -w "${WORKSPACE}"

for executable in bash node npm git chromium ffmpeg codex; do
  command -v "${executable}" >/dev/null 2>&1
done
