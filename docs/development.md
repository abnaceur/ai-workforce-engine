# Development

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer
- Docker with access to a local container engine (PostgreSQL, Redis, and workstation integration tests)
- Chromium installed through Playwright for local E2E execution

Install the locked dependency graph from a fresh checkout:

```bash
npm ci
npx playwright install chromium
```

GitHub Actions installs Chromium and its Linux system dependencies automatically.

## Whole-ecosystem launcher

Start the complete local environment from the repository root:

```bash
npm run dev
```

On its first run the launcher:

1. installs locked dependencies with `npm ci` when `node_modules` is missing;
2. starts isolated PostgreSQL 16, Redis 7, LiveKit, Whisper, and Kokoro containers;
3. waits for both infrastructure health checks;
4. builds every workspace;
5. applies database migrations and the idempotent system seed;
6. starts the API with its embedded realtime gateway;
7. starts the continuous voice agent, workforce web UI, Avatar Lab,
   workstation manager, and TypeScript watch compiler;
8. waits for every listener and prints the usable URLs.

Application output is prefixed by service and retained under `.dev/logs/`.
Ctrl-C terminates the complete process groups and removes the isolated
containers/network. Named PostgreSQL and Redis volumes remain so development
data survives restarts.

Use the lifecycle commands from another terminal when needed:

```bash
npm run dev:setup   # infrastructure, build, migrations, and seed only
npm run dev:status  # readiness and Docker state
npm run dev:logs    # application and infrastructure logs
npm run dev:stop    # coordinated applications/infrastructure shutdown
```

Defaults:

| Component           | Address                                   |
| ------------------- | ----------------------------------------- |
| Workforce UI        | `http://127.0.0.1:4174/`                  |
| API and realtime    | `http://127.0.0.1:3000/`                  |
| Avatar Lab          | `http://127.0.0.1:1122/avatar-lab/mounir` |
| Workstation manager | `http://127.0.0.1:1126/`                  |
| PostgreSQL          | `127.0.0.1:15432`                         |
| Redis               | `127.0.0.1:16379`                         |
| LiveKit signaling   | `ws://127.0.0.1:17880`                    |
| LiveKit RTC         | `127.0.0.1:17881` TCP, `17882` UDP        |
| Whisper STT         | `http://127.0.0.1:19000`                  |
| Kokoro TTS          | `http://127.0.0.1:18880`                  |

Create an ignored `.env.development.local` to override variables without
putting credentials in scripts or Git. Supported launcher controls include:

```dotenv
DEV_HOST=127.0.0.1
DEV_API_PORT=3000
DEV_WEB_PORT=4174
DEV_AVATAR_PORT=1122
DEV_WORKSTATION_PORT=1126
DEV_POSTGRES_PORT=15432
DEV_REDIS_PORT=16379
DEV_LIVEKIT_PORT=17880
DEV_WHISPER_PORT=19000
DEV_KOKORO_PORT=18880
```

Additional controls:

- `DEV_SKIP_INSTALL=1` rejects a missing `node_modules` instead of installing;
- `DEV_SKIP_BUILD=1` uses existing compiled artifacts;
- `DEV_SKIP_SEED=1` skips migrations and seed data;
- `DEV_SKIP_INFRA=1` uses externally supplied `DATABASE_URL` and
  `TASK_QUEUE_REDIS_URL`;
- `DEV_KEEP_INFRA=1` leaves containers running after the foreground launcher
  exits.

When a default port is occupied, the launcher fails before starting any
application. Set the corresponding `DEV_*_PORT` override rather than silently
terminating the existing process.

## Prepare the Mounir marketing worker

Build the pinned isolated workstation image once, start the ecosystem, and run
the idempotent preparation command from another terminal:

```bash
docker build --tag 1122/worker-workstation:0.1.0 docker/workstation
npm run dev
# in another terminal
npm run worker:prepare:mounir
```

The command prepares `1122-digital-marketing-agent` from the seeded Digital
Marketing Agent template, registers and assigns the existing Social Research
skill, configures Browser and Search with scoped permissions, provisions the
`linux-media` Docker workstation, passes recruitment readiness, hires Mounir,
and records his first status update. It is safe to run repeatedly. The worker
page provides **Ask Mounir for an update**, plus a continuous voice view that
keeps listening between turns, supports interruption, animates the Mounir
casual avatar, applies lip-sync, and speaks through local Kokoro audio.

The launcher stores its ephemeral local workstation-manager credential under
the ignored `.dev/` directory so the preparation command can authenticate.
Set `WORKSTATION_MANAGER_SECRET` explicitly when using an external manager.

## Quality commands

Run an individual gate while developing:

```bash
npm run lint
npm run typecheck
npm run test
npm run test:integration
npm run build
npm run test:e2e
```

Run the complete Feature 01 gate before committing:

```bash
npm run verify
```

The suites have intentionally separate boundaries:

- `npm run test` runs fast unit tests from `tests/*.test.ts`;
- `npm run test:integration` runs tests under `tests/integration/` against real repository assets or dependencies;
- `npm run test:e2e` starts Avatar Lab and the workforce web application, then runs their browser scenarios under `tests/e2e/`.

Formatting is available through `npm run format`. Review formatting changes before committing, especially in a worktree that already has local edits.

## Feature workflow

Complete one feature at a time:

1. inspect the existing implementation and relevant tests;
2. implement the smallest complete production capability;
3. add unit, integration, and E2E coverage where applicable;
4. run the feature's focused tests;
5. run `npm run verify` for regression coverage;
6. update documentation and the feature execution record;
7. commit only the completed feature.

Do not continue to the next feature while any required gate is failing.

## Database development

The database integration suite manages an isolated PostgreSQL container automatically. No shared development database is read, changed, or reused by the tests.

To migrate and seed an explicitly configured development database:

```bash
export DATABASE_URL=postgresql://user:password@localhost:5432/workforce
npm run db:migrate --workspace @1122/database
npm run db:seed --workspace @1122/database
```

Never commit the connection URL or place it in documentation with real credentials.

## Queue development

The task queue integration suite starts an isolated Redis container with AOF enabled on a reserved loopback port. It performs a real container stop/start cycle and validates that an accepted task remains executable. The suite also exercises stalled-lock recovery by force-closing one worker and completing the same task in another worker process abstraction. No shared development Redis instance is read or mutated.

## Workstation image development

The workstation integration test builds and runs `docker/workstation/Dockerfile`. A cold build downloads Chromium and FFmpeg system packages and can take several minutes; subsequent builds use BuildKit cache. The test uses quiet build output to avoid buffering the package manager transcript, creates a disposable named volume and containers, then removes those named resources after the assertions complete.
