#!/bin/sh
set -eu

umask 077

test "$(id -u)" = "1122"
test "$(id -g)" = "1122"
test -d "${HOME}"
test -d "${WORKSPACE}"
test -w "${HOME}"
test -w "${WORKSPACE}"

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
  mkdir -p "${WORKSPACE}/${workspace_directory}"
  chmod 0700 "${WORKSPACE}/${workspace_directory}"
done
IFS=${old_ifs}

case "${WORKSTATION_SCREEN_WIDTH:-}" in
  *[!0-9]* | "") exit 64 ;;
esac
case "${WORKSTATION_SCREEN_HEIGHT:-}" in
  *[!0-9]* | "") exit 64 ;;
esac

Xvfb "${DISPLAY}" \
  -screen 0 "${WORKSTATION_SCREEN_WIDTH}x${WORKSTATION_SCREEN_HEIGHT}x24" \
  -nolisten tcp -noreset >/tmp/1122-xvfb.log 2>&1 &
workstation_display_pid=$!

display_ready=false
display_attempt=0
while [ "${display_attempt}" -lt 100 ]; do
  if [ -S "/tmp/.X11-unix/X${DISPLAY#:}" ]; then
    display_ready=true
    break
  fi
  if ! kill -0 "${workstation_display_pid}" 2>/dev/null; then
    break
  fi
  display_attempt=$((display_attempt + 1))
  sleep 0.05
done
if [ "${display_ready}" != true ]; then
  wait "${workstation_display_pid}" 2>/dev/null || true
  exit 70
fi

if [ "$#" -eq 0 ]; then
  set -- sleep infinity
fi

if [ -z "${WORKSPACE_QUOTA_BYTES:-}" ]; then
  exec "$@"
fi

case "${WORKSPACE_QUOTA_BYTES}" in
  *[!0-9]* | "")
    exit 64
    ;;
esac

"$@" &
workstation_child_pid=$!

forward_signal() {
  kill -TERM "${workstation_child_pid}" 2>/dev/null || true
  kill -TERM "${workstation_display_pid}" 2>/dev/null || true
}

trap forward_signal TERM INT

while kill -0 "${workstation_child_pid}" 2>/dev/null; do
  if workspace_usage_line=$(du -sb "${WORKSPACE}" 2>/dev/null); then
    workspace_usage=${workspace_usage_line%%[[:space:]]*}
    case "${workspace_usage}" in
      *[!0-9]* | "")
        ;;
      *)
        if [ "${workspace_usage}" -gt "${WORKSPACE_QUOTA_BYTES}" ]; then
          printf '%s\n' 'workstation workspace quota exceeded' >&2
          kill -KILL "${workstation_child_pid}" 2>/dev/null || true
          wait "${workstation_child_pid}" 2>/dev/null || true
          exit 78
        fi
        ;;
    esac
  fi
  sleep 0.25 || :
done

set +e
wait "${workstation_child_pid}"
workstation_exit_code=$?
set -e
kill -TERM "${workstation_display_pid}" 2>/dev/null || true
wait "${workstation_display_pid}" 2>/dev/null || true
exit "${workstation_exit_code}"
