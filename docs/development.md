# Development

## Requirements

- Node.js 20.19 or newer
- npm 10 or newer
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
- `npm run test:e2e` starts Avatar Lab and runs the browser scenarios under `tests/e2e/`.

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
