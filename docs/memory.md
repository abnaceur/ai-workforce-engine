# Memory

`@1122/memory` owns worker-scoped memory persistence and relevance retrieval. It supports working, episodic, semantic, worker-profile, and domain-knowledge classes through a repository abstraction; PostgreSQL is the first implementation.

Each entry records its worker, optional same-worker task, source, content, importance from 0 to 1, normalized tags, bounded JSON metadata, and timestamps. Deletion is soft so provenance remains available to retention and audit workflows while deleted content is excluded from ordinary reads and retrieval.

## Retrieval

Retrieval always requires a non-empty text query or at least one tag and returns at most 50 results. It never offers an unbounded “load all memory” operation. Optional class and minimum-importance filters narrow candidates before ranking.

The PostgreSQL implementation safely converts parameterized text into normalized OR lexemes and ranks matches using:

```text
full-text relevance
+ importance
+ tag overlap
+ bounded recency contribution
```

Results are isolated by worker at the SQL boundary and sorted deterministically. Cross-worker task attachment is rejected by a composite foreign key. Hostile query text remains data and cannot alter SQL.

`MemoryService` emits only safe IDs and classification in lifecycle events. Retrieval telemetry contains worker ID and result count—not the query or memory content. An orchestrator composes selected results into the runtime's structured `MEMORY` section; the Codex adapter never queries the database or loads conversation history itself.

This first retriever is deterministic lexical/tag ranking. A future embedding provider can implement the same `MemoryRepository` contract without changing agent runtime or task business logic.
