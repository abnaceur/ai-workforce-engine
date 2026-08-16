# Worker Recruitment

Recruitment turns a configured draft worker into a verified, active worker. It
is persisted independently from the worker lifecycle and cannot be bypassed by
calling the worker activation endpoint directly.

## Flow

1. Create a draft worker and configure its identity, role, domain, avatar,
   skills, tools, permissions, and workstation profile.
2. Start recruitment with `POST /workers/:workerId/recruitment`, recording the
   job definition and optional template/profile identifiers.
3. Provision the configured workstation through the workstation manager.
4. Run `POST /workers/:workerId/recruitment/readiness`.
5. Resolve every failed check and rerun readiness.
6. Call `POST /workers/:workerId/recruitment/hire` only when status is
   `ready_to_hire`.

The operator UI is available at
`/?view=recruit-worker&worker=<workerId>`.

## Readiness checks

Readiness independently validates:

- complete identity, role, and job definition;
- active domain;
- available configured avatar, or an intentionally omitted avatar;
- runtime profile present in typed `CODEX_RUNTIME_PROFILES` configuration;
- at least one versioned skill;
- at least one assigned tool;
- every assigned permission is declared and has both worker and platform allow
  authority;
- a ready or running workstation matching the configured profile.

Results are replaced atomically on each run and persisted in
`worker_readiness_checks`. Failed runs use `readiness_failed`; successful runs
use `ready_to_hire`. Starting an already ready or hired recruitment is rejected.

## Activation invariant

`WorkerService.activate` checks the persisted recruitment state before the
`draft → provisioning → ready` transitions. The operator UI only displays the
hire action after all checks pass, but backend enforcement remains the security
boundary.

Recruitment start, readiness result, and hire actions create immutable audit
records. Hired recruitments retain their checks and `hired_at` timestamp.
