# Domains

A domain defines a worker's operating responsibility, objectives, constraints, policies, measurable targets, and default skill/tool assignments. Domains are workforce definitions in `@1122/worker-protocol` and remain independent of avatars, renderers, and role-specific implementations.

## API

The API exposes:

```text
POST   /domains
GET    /domains
GET    /domains/:id
GET    /domains/:id/versions
PATCH  /domains/:id
DELETE /domains/:id
```

Create and update bodies are allowlisted and validated. Slugs use lowercase kebab case; names cannot be blank; text-list entries cannot be blank; and default skill/tool identifiers must be UUIDs. Active slugs are unique.

Example create body:

```json
{
  "slug": "research",
  "name": "Research",
  "description": "Evidence-based research and synthesis",
  "objectives": ["Produce verified findings"],
  "constraints": ["Do not fabricate facts"],
  "policies": ["Cite sources"],
  "responsibilities": ["Collect evidence", "Rank findings"],
  "targets": [
    {
      "metric": "research-briefs",
      "value": 2,
      "period": "day",
      "enabled": true
    }
  ],
  "defaultSkillIds": [],
  "defaultToolIds": []
}
```

Responsibility entries are unique, non-empty strings. Target metric names are
unique kebab-case identifiers; values must be positive and bounded, periods are
`hour`, `day`, `week`, or `month`, and targets can be disabled without deleting
their versioned definition.

## Immutable versions

Every domain starts at version 1. A patch must provide the version observed by the caller:

```json
{
  "version": 1,
  "objectives": ["Produce verified and actionable findings"]
}
```

The update locks the current definition, rejects a stale version with `409 DOMAIN_VERSION_CONFLICT`, advances the version, and writes an immutable snapshot in the same PostgreSQL transaction. `GET /domains/:id/versions` returns snapshots in ascending version order, including after soft deletion. Future task runs can therefore record and retrieve the exact domain version used instead of silently inheriting later edits.

## Deletion and worker safety

Deletion is a recoverable soft delete. A domain assigned to any active worker cannot be deleted and returns `409 DOMAIN_IN_USE`. Worker creation and domain reassignment lock and verify the referenced domain inside their write transaction, so a deleted domain cannot be assigned even though its retained database row and history remain available.

An unavailable domain returns `404`; malformed input returns `400`; duplicate slugs, stale updates, and in-use deletion return `409`.
