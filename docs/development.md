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
