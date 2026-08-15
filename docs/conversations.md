# Conversations

`@1122/conversations` persists worker conversations independently of browser or process lifetime. A conversation belongs to exactly one worker and may reference one task owned by that worker.

## Stored context

The PostgreSQL repository stores:

```text
conversation
participants
messages
tool-call references
task references
workspace-file attachments
```

The assigned worker is always a participant. Additional operator and system participants have stable external identities and display names. A message author must be an active participant in that exact conversation. Composite foreign keys prevent a message, task run, or workspace file owned by another worker or conversation from being attached.

`ConversationService` persists a message and its content-free domain event transactionally, then publishes the persisted event through the internal event bus. Event payloads contain IDs and the message role, never message content, attachment content, or tool input/output.

## Context continuation

`PostgresConversationRepository.context` reloads context from PostgreSQL, so continuation survives a page reload or service restart. It returns the newest requested window in chronological order, along with its participants, tool calls, and attachments. `hasMore` tells callers whether older messages exist.

Context reads are always scoped by both conversation and worker. They require an explicit limit from 1 through 100; an unbounded history read is rejected. Agent orchestration can therefore select a bounded recent conversation window separately from relevance-ranked long-term memory.

Tool-call records preserve the provider call identifier, exact task/run when present, lifecycle status, and timestamps. Credentials, arbitrary tool payloads, and tool output are not stored in the conversation tables.
