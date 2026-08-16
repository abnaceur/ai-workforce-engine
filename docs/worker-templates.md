# Worker Templates

Worker templates are versioned, reusable configuration defaults for worker
creation. They do not contain worker-specific behavior and never activate a
worker. Operators can change every applied default before creation.

## Data model

A template records a role, domain, optional avatar and voice, runtime and
workstation profiles, skill IDs, and tool/permission defaults. Active slugs are
unique. Each successful update increments `version` and writes an immutable
snapshot to `worker_template_versions`, allowing past task and recruitment
records to retain an exact template reference.

The development seed includes `Digital Marketing Agent`, configured for the
Mounir avatar and the default Codex runtime. Skills and tools are intentionally
empty until registered provider capabilities exist.

## API

- `POST /worker-templates` creates version 1.
- `GET /worker-templates` lists active templates.
- `GET /worker-templates/:id` returns an active template.
- `GET /worker-templates/:id/versions` returns immutable snapshots.
- `PATCH /worker-templates/:id` requires the current `version` and rejects a
  stale update.
- `DELETE /worker-templates/:id` soft-deletes the active template while
  preserving its version history.

Domain, avatar, skill, and tool references must be active. Every default tool
permission must be declared by that tool; duplicate tools and empty permission
sets are rejected. Templates therefore cannot grant undeclared authority.

## Worker creation

The Role step in the twelve-step creation wizard lists templates. Selecting one
applies only defaults that are still present in the live catalog. The operator
may then edit the role, domain, avatar, voice, runtime, skills, tools,
permissions, and workstation normally. The selected template ID is carried
into recruitment for traceability.
