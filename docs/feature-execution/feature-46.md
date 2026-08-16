# Feature 46 — Browser Capability

## Status

COMPLETE

## Changed

- Added worker-owned persistent Playwright browser sessions
- Added navigate, click, type, read, download, upload, and screenshot operations
- Added exact and wildcard domain restrictions on every network request
- Denied non-HTTP schemes, URL credentials, and private networks by default
- Added bounded operation, page, upload, download, and screenshot sizes/timeouts
- Mediated file operations through the worker workstation artifact boundary
- Enforced worker ownership on every session operation
- Exposed separately permissioned tools for deny-by-default authorization/audit
- Added injectable browser launch composition without exposing Playwright pages

## Tests added

- Exact/wildcard domain, private network, and file-scheme policy rejection
- Browser tool permission descriptor validation
- Real Chromium navigation, click, type, and visible-page read
- Real controlled download and artifact content validation
- Oversized download rejection
- Workspace-backed upload and browser-observed filename
- Real screenshot persistence
- Redirect/navigation allowlist and cross-worker session denial

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (41 files, 161 tests)
npm run test:integration       PASS (25 files, 82 tests)
npm run build                  PASS (40 workspaces)
npm run test:e2e               PASS (8 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
