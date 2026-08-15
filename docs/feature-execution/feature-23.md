# Feature 23 — Conversation Memory

## Status

COMPLETE

## Changed

- Added the `@1122/conversations` package
- Added conversations, participants, messages, tool-call references, and attachments
- Made the assigned worker an explicit participant in every conversation
- Added exact worker/conversation/task/run/message/file ownership constraints
- Added bounded chronological context reconstruction from PostgreSQL
- Preserved tool-call identity and workspace-file provenance without storing tool payloads
- Added runtime validation for identities, roles, statuses, content, dates, and limits
- Added content-free persisted conversation events
- Separated bounded conversation context from relevance-ranked long-term memory

## Tests added

- Conversation, participant, message, and tool-call normalization
- Duplicate participant and malformed runtime-value rejection
- Real PostgreSQL persistence and reconstruction through a new repository instance
- Chronological windowing and `hasMore` behavior
- Participant, tool-call, and attachment reconstruction
- Cross-worker conversation, task, run, message, and workspace-file isolation
- Missing or inactive author rejection
- Unbounded context-read rejection
- Content-free event validation
- Migration completeness and idempotency

## Validation

```text
npm audit --audit-level=moderate PASS (0 vulnerabilities)
npm run lint                   PASS
npm run typecheck              PASS
npm run test                   PASS (22 files, 95 tests)
npm run test:integration       PASS (12 files, 56 tests; real PostgreSQL recovery and isolation included)
npm run build                  PASS (26 workspaces)
npm run test:e2e               PASS (2 Chromium tests)
npm run verify                 PASS
```

## Result

PASS

```text
FEATURE_STATUS=COMPLETE
```
