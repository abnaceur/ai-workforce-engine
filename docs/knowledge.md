# Worker Knowledge Base

`@1122/knowledge` provides reusable ingestion and retrieval contracts for persistent worker reference material. Resources belong to a worker; the engine does not embed Mounir, marketing, or any other domain assumption in the package.

Examples include brand guidance, product documentation, strategies, audience references, campaign history, and approved terminology.

## Ingestion

Each resource has a stable slug and positive integer version. Versions are immutable and monotonic per worker and slug. Repeating the exact active definition is idempotent; changing an existing version or reusing a deleted version is rejected. A new definition must use a higher version.

`KnowledgeContentLoader` separates content access from storage and indexing. Included loaders support:

- bounded UTF-8 inline text;
- registered workspace files read through the existing integrity-checking workspace boundary.

The workspace loader verifies the file ID, canonical base64, SHA-256 digest, worker ownership delegated to the file reader, supported text media type, and a 5 MiB limit. Binary parsing and remote collection can add loaders without changing the repository or retrieval contract.

Loaded content is split deterministically into bounded chunks. PostgreSQL stores the immutable resource definition, provenance hash, tags, bounded metadata, and individually hashed chunks in one transaction. A composite foreign key prevents a worker from ingesting another worker's registered file.

## Retrieval

Retrieval requires a text query or tag and has a hard 50-chunk ceiling. A parameterized PostgreSQL full-text query ranks matching chunks with tag and document-order signals. Results contain the exact resource version and chunk identity.

Only the highest recorded version of a resource slug is eligible. If that version is deleted, older content does not silently reappear. Exact historical versions remain queryable through `listVersions` for audit and future task-run reproduction.

Knowledge lifecycle events contain only resource identity, worker, slug, and version. Source text, metadata, and file contents are excluded. Conversation context, relevance-ranked memory, and reference knowledge remain separate inputs that orchestration can independently bound before constructing runtime context.
