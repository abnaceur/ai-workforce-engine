#!/bin/sh
set -eu

umask 077

test "$(id -u)" = "1122"
test "$(id -g)" = "1122"
test -d "${HOME}"
test -d "${WORKSPACE}"
test -w "${HOME}"
test -w "${WORKSPACE}"

if [ "$#" -eq 0 ]; then
  set -- sleep infinity
fi

exec "$@"
