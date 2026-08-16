# Worker Creation Wizard

Operators create workers at `/?view=create-worker`. The wizard follows twelve
explicit steps: Identity, Role, Domain, Avatar, Voice, Runtime, Skills, Tools,
Permissions, Workstation, Review, and Create.

Domains and versioned skills come from their canonical APIs. Avatars and tools
come from `GET /worker-creation/catalog`, which returns only active registered
assets and tools. Runtime, voice, and workstation profile IDs are operator
inputs validated against the same reference-ID format as the worker API; their
provider-side readiness is intentionally handled during recruitment readiness,
not inferred by this wizard.

## Persistence

Creation writes a canonical draft worker, then applies skill and tool
assignments using idempotent endpoints. If an assignment fails after the worker
is created, the page retains that worker ID and retrying continues configuration
without creating a duplicate worker.

Selected tool permissions must be declared by the selected tool. The API stores
the exact assignment and worker-scope allow policies in one transaction. It
does not grant platform authority, so the existing deny-by-default permission
lattice remains intact. Successful configuration and rejected privilege
escalation attempts are written to immutable audit logs.

The wizard never provisions or activates a worker. Successful creation ends in
`draft`; provisioning and readiness remain explicit later actions.

## Validation

Pure model tests cover slug generation, step validation, undeclared permission
rejection, and canonical worker input generation. PostgreSQL integration tests
cover catalogs, assignments, permission policies, rollback, and audit records.
The browser test traverses all twelve steps and validates the final requests.
