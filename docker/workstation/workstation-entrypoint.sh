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
exit "${workstation_exit_code}"
