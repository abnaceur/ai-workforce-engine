# Feature 28 — Text Chat

## Status

COMPLETE

## Changed

- Added a provider-independent `@1122/chat` orchestration package
- Added conservative, deterministic conversation-versus-task intent routing
- Persisted every operator turn before dispatching downstream work
- Created canonical queued tasks with conversation, message, and attachment traceability
- Restored conversation and linked task state from shareable worker/chat URLs
- Added content-free `conversation.response.requested` events for runtime answers
- Exposed worker chat send and bounded conversation-context HTTP endpoints
- Enforced worker, participant, message, workspace-file, and conversation ownership
- Added a production workforce React chat surface with worker identity, avatar, status, persisted messages, attachments, composer, pending response state, and task indicators
- Added same-origin development API proxying without embedding credentials

## Tests added

- Intent classification and bounded input validation
- Task creation, attachment deduplication, and traceability
- Conversation response dispatch without fabricated assistant text
- Real Nest API and PostgreSQL persistence
- Cross-worker conversation denial and malformed attachment rejection
- Chromium operator chat and task-indicator flow

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (26 files, 108 tests)
npm run test:integration       PASS (16 files, 64 tests)
npm run build                  PASS (30 workspaces)
npm run test:e2e               PASS (3 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
