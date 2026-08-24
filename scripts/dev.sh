#!/usr/bin/env bash
set -Eeuo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_root="$(cd "$script_dir/.." && pwd)"
compose_file="$repository_root/docker/dev/compose.yml"
state_dir="$repository_root/.dev"
log_dir="$state_dir/logs"
pid_file="$state_dir/dev.pid"
command_name="${1:-start}"

if [[ $# -gt 0 ]]; then shift; fi
if [[ $# -gt 0 ]]; then
  printf 'Unexpected argument: %s\n' "$1" >&2
  exit 64
fi

cd "$repository_root"

if [[ -f .env.development.local ]]; then
  set -a
  # This file is deliberately untracked and is controlled by the developer.
  # shellcheck disable=SC1091
  source .env.development.local
  set +a
fi

dev_host="${DEV_HOST:-127.0.0.1}"
api_port="${DEV_API_PORT:-${WORKFORCE_PORT:-3000}}"
web_port="${DEV_WEB_PORT:-4174}"
avatar_port="${DEV_AVATAR_PORT:-1122}"
workstation_port="${DEV_WORKSTATION_PORT:-${WORKSTATION_MANAGER_PORT:-1126}}"
postgres_port="${DEV_POSTGRES_PORT:-15432}"
redis_port="${DEV_REDIS_PORT:-16379}"
whisper_port="${DEV_WHISPER_PORT:-19000}"
kokoro_port="${DEV_KOKORO_PORT:-18880}"
livekit_port="${DEV_LIVEKIT_PORT:-17880}"
compose_project="${DEV_COMPOSE_PROJECT:-ai-workforce-dev}"

export NODE_ENV="${NODE_ENV:-development}"
export WORKFORCE_HOST="${WORKFORCE_HOST:-$dev_host}"
export WORKFORCE_PORT="$api_port"
export WORKSTATION_MANAGER_HOST="${WORKSTATION_MANAGER_HOST:-$dev_host}"
export WORKSTATION_MANAGER_PORT="$workstation_port"
export DATABASE_URL="${DATABASE_URL:-postgresql://workforce:workforce@127.0.0.1:${postgres_port}/workforce}"
export TASK_QUEUE_REDIS_URL="${TASK_QUEUE_REDIS_URL:-redis://127.0.0.1:${redis_port}/0}"
export WORKFORCE_API_ORIGIN="${WORKFORCE_API_ORIGIN:-http://${dev_host}:${api_port}}"
export DEV_POSTGRES_PORT="$postgres_port"
export DEV_REDIS_PORT="$redis_port"
export DEV_WHISPER_PORT="$whisper_port"
export DEV_KOKORO_PORT="$kokoro_port"
export DEV_LIVEKIT_PORT="$livekit_port"
export STT_PROVIDER="${STT_PROVIDER:-whisper-local}"
export STT_ENDPOINT="${STT_ENDPOINT:-http://127.0.0.1:${whisper_port}/v1/audio/transcriptions}"
export STT_MAX_AUDIO_BYTES="${STT_MAX_AUDIO_BYTES:-26214400}"
export STT_TIMEOUT_MS="${STT_TIMEOUT_MS:-120000}"
export TTS_PROVIDER="${TTS_PROVIDER:-kokoro-local}"
export TTS_ENDPOINT="${TTS_ENDPOINT:-http://127.0.0.1:${kokoro_port}/v1/audio/speech}"
export TTS_TIMEOUT_MS="${TTS_TIMEOUT_MS:-120000}"
export LIVEKIT_URL="${LIVEKIT_URL:-ws://${dev_host}:${livekit_port}}"
export LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-devkey}"
export LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-secret}"
export LIVEKIT_AGENT_NAME="${LIVEKIT_AGENT_NAME:-workforce-voice}"

compose=(docker compose --project-name "$compose_project" --file "$compose_file")
service_pids=()
service_names=()
tail_pids=()
cleaning_up=0

usage() {
  cat <<'EOF'
1122 AI Workforce development ecosystem

Usage: npm run dev [-- <command>]

Commands:
  start   Set up infrastructure, migrate/seed, and supervise all apps (default)
  setup   Install/build and prepare PostgreSQL/Redis without starting apps
  stop    Stop a running launcher and the isolated development infrastructure
  status  Show application ports and infrastructure state
  logs    Follow retained application logs and Docker infrastructure logs
  help    Show this help

Optional environment:
  DEV_SKIP_INSTALL=1   Do not run npm ci when node_modules is missing
  DEV_SKIP_BUILD=1     Do not run the initial workspace build
  DEV_SKIP_SEED=1      Do not run database migrations and seed data
  DEV_SKIP_INFRA=1     Use externally configured DATABASE_URL/Redis
  DEV_KEEP_INFRA=1     Leave PostgreSQL/Redis running after launcher exit
  DEV_HOST, DEV_API_PORT, DEV_WEB_PORT, DEV_AVATAR_PORT,
  DEV_WORKSTATION_PORT, DEV_POSTGRES_PORT, DEV_REDIS_PORT,
  DEV_WHISPER_PORT, DEV_KOKORO_PORT, DEV_LIVEKIT_PORT

Local overrides may be placed in .env.development.local (never commit it).
EOF
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf 'Required command is unavailable: %s\n' "$1" >&2
    exit 69
  fi
}

port_open() {
  (echo >"/dev/tcp/$1/$2") >/dev/null 2>&1
}

require_free_port() {
  if port_open "$dev_host" "$2"; then
    printf '%s port is already in use: %s:%s\n' "$1" "$dev_host" "$2" >&2
    exit 73
  fi
}

wait_for_port() {
  local name="$1" host="$2" port="$3" pid="$4" attempts=0
  while (( attempts < 120 )); do
    if port_open "$host" "$port"; then return 0; fi
    if ! kill -0 "$pid" 2>/dev/null; then
      printf '%s exited before becoming ready. See %s/%s.log\n' \
        "$name" "$log_dir" "$name" >&2
      return 1
    fi
    attempts=$((attempts + 1))
    sleep 0.5
  done
  printf '%s did not become ready on %s:%s\n' "$name" "$host" "$port" >&2
  return 1
}

start_service() {
  local name="$1"
  shift
  local log_file="$log_dir/$name.log"
  printf 'Starting %-20s log: %s\n' "$name" "$log_file"
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" >"$log_file" 2>&1 &
  else
    "$@" >"$log_file" 2>&1 &
  fi
  service_pids+=("$!")
  service_names+=("$name")
  tail -n 0 -F "$log_file" 2>/dev/null | sed -u "s/^/[$name] /" &
  tail_pids+=("$!")
}

stop_process_group() {
  local pid="$1"
  if ! kill -0 "$pid" 2>/dev/null; then return; fi
  if command -v setsid >/dev/null 2>&1; then
    kill -TERM -- "-$pid" 2>/dev/null || true
  else
    kill -TERM "$pid" 2>/dev/null || true
  fi
}

cleanup() {
  local exit_code=$?
  if (( cleaning_up )); then return; fi
  cleaning_up=1
  trap - EXIT INT TERM
  printf '\nStopping 1122 development applications...\n'
  for pid in "${service_pids[@]:-}"; do stop_process_group "$pid"; done
  for pid in "${tail_pids[@]:-}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${service_pids[@]:-}"; do wait "$pid" 2>/dev/null || true; done
  if [[ -f "$pid_file" ]] && [[ "$(<"$pid_file")" == "$$" ]]; then
    rm -f "$pid_file"
  fi
  if [[ "${DEV_SKIP_INFRA:-0}" != "1" && "${DEV_KEEP_INFRA:-0}" != "1" ]]; then
    printf 'Stopping isolated PostgreSQL and Redis...\n'
    "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true
  fi
  exit "$exit_code"
}

install_dependencies() {
  require_command node
  require_command npm
  local node_major
  node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
  if (( node_major < 20 )); then
    printf 'Node.js 20.19 or newer is required; found %s\n' "$(node --version)" >&2
    exit 69
  fi
  if [[ ! -d node_modules ]]; then
    if [[ "${DEV_SKIP_INSTALL:-0}" == "1" ]]; then
      printf 'node_modules is missing and DEV_SKIP_INSTALL=1 was supplied.\n' >&2
      exit 69
    fi
    printf 'Installing locked npm dependencies...\n'
    npm ci
  fi
}

configure_ephemeral_secrets() {
  if [[ -z "${WORKFORCE_INTERNAL_SECRET:-}" ]]; then
    WORKFORCE_INTERNAL_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
    export WORKFORCE_INTERNAL_SECRET
  fi
  if [[ -z "${WORKSTATION_MANAGER_SECRET:-}" ]]; then
    WORKSTATION_MANAGER_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
    export WORKSTATION_MANAGER_SECRET
  fi
  mkdir -p "$state_dir"
  umask 077
  printf '%s' "$WORKSTATION_MANAGER_SECRET" >"$state_dir/workstation-manager.secret"
}

start_infrastructure() {
  if [[ "${DEV_SKIP_INFRA:-0}" == "1" ]]; then
    printf 'Using externally configured PostgreSQL and Redis.\n'
    return
  fi
  require_command docker
  docker info >/dev/null 2>&1 || {
    printf 'Docker is installed but its daemon is unavailable.\n' >&2
    exit 69
  }
  printf 'Starting isolated PostgreSQL, Redis, LiveKit, Whisper, and Kokoro...\n'
  "${compose[@]}" up --detach --wait --wait-timeout 180
}

build_and_seed() {
  if [[ "${DEV_SKIP_BUILD:-0}" != "1" ]]; then
    printf 'Building all workspaces...\n'
    npm run build
  elif [[ ! -f apps/api/dist/main.js || ! -f packages/database/dist/cli/seed.js ]]; then
    printf 'DEV_SKIP_BUILD=1 requires existing compiled application artifacts.\n' >&2
    exit 69
  fi
  if [[ "${DEV_SKIP_SEED:-0}" != "1" ]]; then
    printf 'Applying database migrations and idempotent system seed...\n'
    node packages/database/dist/cli/migrate.js
    node packages/database/dist/cli/seed.js
  fi
}

show_status() {
  local launcher_running=0
  if [[ -f "$pid_file" ]]; then
    local launcher_pid
    launcher_pid="$(<"$pid_file")"
    if [[ "$launcher_pid" =~ ^[0-9]+$ ]] && kill -0 "$launcher_pid" 2>/dev/null; then
      launcher_running=1
    fi
  fi
  printf '1122 development endpoints\n'
  for entry in \
    "app|API|$api_port" \
    "app|Workforce web|$web_port" \
    "app|Avatar Lab|$avatar_port" \
    "app|Workstation manager|$workstation_port" \
    "infra|PostgreSQL|$postgres_port" \
    "infra|Redis|$redis_port" \
    "infra|LiveKit voice|$livekit_port" \
    "infra|Whisper STT|$whisper_port" \
    "infra|Kokoro TTS|$kokoro_port"; do
    IFS='|' read -r kind name port <<<"$entry"
    state=stopped
    if port_open "$dev_host" "$port"; then
      if [[ "$kind" == "infra" || "$launcher_running" == "1" ]]; then
        state=ready
      else
        state=occupied
      fi
    fi
    printf '  %-22s %-7s %s:%s\n' "$name" "$state" "$dev_host" "$port"
  done
  if command -v docker >/dev/null 2>&1 && [[ -f "$compose_file" ]]; then
    "${compose[@]}" ps 2>/dev/null || true
  fi
}

case "$command_name" in
  help|-h|--help)
    usage
    exit 0
    ;;
  status)
    show_status
    exit 0
    ;;
  stop)
    if [[ -f "$pid_file" ]]; then
      launcher_pid="$(<"$pid_file")"
      if [[ "$launcher_pid" =~ ^[0-9]+$ ]] && kill -0 "$launcher_pid" 2>/dev/null; then
        printf 'Stopping development launcher (PID %s)...\n' "$launcher_pid"
        kill -TERM "$launcher_pid"
      fi
    fi
    if command -v docker >/dev/null 2>&1 && [[ "${DEV_SKIP_INFRA:-0}" != "1" ]]; then
      "${compose[@]}" down --remove-orphans
    fi
    exit 0
    ;;
  logs)
    mkdir -p "$log_dir"
    if command -v docker >/dev/null 2>&1 && [[ "${DEV_SKIP_INFRA:-0}" != "1" ]]; then
      "${compose[@]}" logs --follow --tail 50 &
      docker_log_pid=$!
      trap 'kill "$docker_log_pid" 2>/dev/null || true' EXIT INT TERM
    fi
    shopt -s nullglob
    logs=("$log_dir"/*.log)
    if (( ${#logs[@]} == 0 )); then
      printf 'No application logs exist yet. Run `npm run dev` first.\n'
      wait "${docker_log_pid:-}" 2>/dev/null || true
    else
      tail -n 50 -F "${logs[@]}"
    fi
    exit 0
    ;;
  setup|start)
    ;;
  *)
    printf 'Unknown development command: %s\n\n' "$command_name" >&2
    usage >&2
    exit 64
    ;;
esac

install_dependencies
configure_ephemeral_secrets

if [[ "$command_name" == "start" ]]; then
  mkdir -p "$log_dir"
  if [[ -f "$pid_file" ]]; then
    existing_pid="$(<"$pid_file")"
    if [[ "$existing_pid" =~ ^[0-9]+$ ]] && kill -0 "$existing_pid" 2>/dev/null; then
      printf 'The development ecosystem is already supervised by PID %s.\n' "$existing_pid" >&2
      exit 73
    fi
  fi
  require_free_port API "$api_port"
  require_free_port 'Workforce web' "$web_port"
  require_free_port 'Avatar Lab' "$avatar_port"
  require_free_port 'Workstation manager' "$workstation_port"
  printf '%s\n' "$$" >"$pid_file"
  trap cleanup EXIT INT TERM
fi

start_infrastructure
build_and_seed

if [[ "$command_name" == "setup" ]]; then
  printf '\nDevelopment infrastructure is ready. Run `npm run dev` to start applications.\n'
  show_status
  exit 0
fi

start_service compiler npx tsc -b --watch --preserveWatchOutput
start_service api node --enable-source-maps --watch apps/api/dist/main.js
start_service workstation node --enable-source-maps --watch apps/workstation-manager/dist/main.js
start_service voice-agent npm run dev --workspace @1122/voice-agent
start_service web env WORKFORCE_API_ORIGIN="$WORKFORCE_API_ORIGIN" \
  npm run dev --workspace @1122/web -- --host "$dev_host" --port "$web_port" --strictPort
start_service avatar env AVATAR_LAB_OPEN=false \
  npm run dev --workspace @1122/avatar-lab -- --host "$dev_host" --port "$avatar_port" --strictPort

wait_for_port API "$dev_host" "$api_port" "${service_pids[1]}"
wait_for_port 'Workstation manager' "$dev_host" "$workstation_port" "${service_pids[2]}"
wait_for_port 'Workforce web' "$dev_host" "$web_port" "${service_pids[4]}"
wait_for_port 'Avatar Lab' "$dev_host" "$avatar_port" "${service_pids[5]}"

printf '\n1122 AI Workforce ecosystem is ready\n'
printf '  Workforce UI:       http://%s:%s/\n' "$dev_host" "$web_port"
printf '  API + realtime:     http://%s:%s/\n' "$dev_host" "$api_port"
printf '  Avatar Lab:         http://%s:%s/avatar-lab/mounir\n' "$dev_host" "$avatar_port"
printf '  Avatar validator:   http://%s:%s/avatar-lab/validator\n' "$dev_host" "$avatar_port"
printf '  Workstation manager http://%s:%s/\n' "$dev_host" "$workstation_port"
printf '  LiveKit voice:      ws://%s:%s/\n' "$dev_host" "$livekit_port"
printf '\nPress Ctrl-C to stop applications and infrastructure.\n\n'

while true; do
  for index in "${!service_pids[@]}"; do
    if ! kill -0 "${service_pids[$index]}" 2>/dev/null; then
      printf '%s stopped unexpectedly. See %s/%s.log\n' \
        "${service_names[$index]}" "$log_dir" "${service_names[$index]}" >&2
      exit 1
    fi
  done
  sleep 1
done
