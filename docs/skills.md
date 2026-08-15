# Skills

Skills are versioned, reusable operating instructions loaded from `SKILL.md` files. The `@1122/skills` package owns parsing, safe filesystem access, immutable registration, and worker assignment. Orchestration code consumes typed definitions and does not embed digital-marketing instructions.

## Definition contract

Every file must be named `SKILL.md` and contain these second-level sections exactly once:

```text
Metadata
Purpose
Inputs
Outputs
Constraints
Allowed tools
Validation
Failure handling
```

`Metadata` uses `key: value` lines for `slug`, `name`, `version`, and `description`. Purpose is prose. All other sections are non-empty Markdown bullet lists. Slugs and allowed-tool identifiers are validated before registration.

The reference definition is [the social research skill](../skills/digital-marketing/research/SKILL.md). New definitions can be added beneath the configured root without rebuilding or redeploying orchestration code.

## Safe loading

`SKILLS_ROOT` selects the only readable definition root and defaults to `skills`. Registration accepts a relative path such as:

```json
{ "definitionPath": "digital-marketing/research/SKILL.md" }
```

The loader resolves the configured root and target using filesystem canonical paths. It rejects absolute paths, traversal, escaping symlinks, wrong filenames, non-files, and files larger than 256 KiB. It reads and sizes the same open file handle to avoid replacement races.

## Registration and versions

Register a definition with:

```text
POST /skills/register
GET  /skills
GET  /skills/:id
```

Registration calculates a SHA-256 content hash and stores both the parsed definition snapshot and normalized relative path in PostgreSQL. Re-registering identical content is idempotent. Changing a registered `(slug, version)` returns `409 SKILL_VERSION_CONFLICT`; the file must increment its version. Version numbers for a slug are monotonic, and registration is serialized per slug to prevent concurrent duplicate histories.

Consumers load the database snapshot by skill ID, not mutable filesystem content. Past worker/task references therefore retain the exact skill version even after a newer file is registered.

## Worker assignment

Workers can have multiple exact skill versions:

```text
GET    /workers/:workerId/skills
POST   /workers/:workerId/skills/:skillId
DELETE /workers/:workerId/skills/:skillId
```

Assignment and removal are idempotent. Both worker and skill must be active, and their rows are locked during assignment so deletion cannot race the reference check. Assignments use the `worker_skills` relation rather than embedding instructions in worker or avatar definitions.
