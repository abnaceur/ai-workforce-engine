#!/bin/sh
set -eu

test "$(id -u)" = "1122"
test "$(id -g)" = "1122"
test "${HOME}" = "/home/worker"
test "${WORKSPACE}" = "/workspace"
test -r "${HOME}"
test -w "${WORKSPACE}"
test -S "/tmp/.X11-unix/X${DISPLAY#:}"

old_ifs=${IFS}
IFS=:
for workspace_directory in ${WORKSPACE_DIRECTORIES:-inbox:current:output:archive}; do
  case "${workspace_directory}" in
    inbox | current | output | archive | media/incoming | media/processed)
      ;;
    *)
      exit 64
      ;;
  esac
  test -d "${WORKSPACE}/${workspace_directory}"
  test -w "${WORKSPACE}/${workspace_directory}"
done
IFS=${old_ifs}

for executable in bash node npm git chromium ffmpeg codex Xvfb; do
  command -v "${executable}" >/dev/null 2>&1
done
