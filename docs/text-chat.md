# Text Chat

`@1122/chat` routes an operator turn without coupling the HTTP layer to tasks, PostgreSQL, a particular AI provider, or the browser UI. `WorkerChatService` uses the existing worker, conversation, and task service contracts.

## Outcomes

Every accepted turn is first persisted as a user-authored conversation message. Workspace file attachments are references to registered `workspace_files`; composite database foreign keys reject files belonging to another worker or message.

The conservative intent router produces one of two outcomes:

```text
explicit action request -> canonical queued task
question / ambiguous turn -> conversation response requested
```

Action requests include their conversation ID, source message ID, and attachment IDs in bounded task input. Their idempotency key is derived from the persisted message ID, and the source message is linked back to the resulting task so status survives reloads. Non-actionable turns persist and publish `conversation.response.requested`; they do not manufacture a hardcoded assistant answer. An agent-runtime consumer must answer that exact message by persisting a real assistant turn.

## HTTP API

```text
POST /workers/:workerId/chat
GET  /workers/:workerId/conversations/:conversationId?limit=50
GET  /workers/:workerId/tasks
```

The send body requires `operatorId`, `operatorName`, and `content`. It may include an existing `conversationId`, up to 20 registered workspace `attachmentIds`, and a task `priority`. Continuing a conversation requires the same operator participant identity used when it was created.

Conversation reads are worker-scoped and bounded to 1–100 messages. Invalid UUIDs, unknown workers, cross-worker conversations, foreign attachments, oversized content, and invalid priority values are rejected.

## Operator UI

`@1122/web` loads workers from the API and displays the selected worker's avatar thumbnail, name, role, live lifecycle status, persisted conversation, workspace attachment references, composer, response-request status, and task indicators. The worker and conversation can be selected with `?worker=<uuid>&conversation=<uuid>`; successful sends update that URL so a reload restores the same conversation and its task states.

During development, Vite proxies `/workers` to `WORKFORCE_API_ORIGIN` (default `http://127.0.0.1:3000`). Production should route the web application and API behind the same origin. If `VITE_API_ORIGIN` is supplied at build time, that explicit API origin is used instead and the deployment must configure its corresponding cross-origin policy.
