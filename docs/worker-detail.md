# Worker Detail

The worker detail page is available at
`/?view=worker&worker=<workerId>`. It refreshes every 15 seconds and exposes ten
operator views:

- Overview
- Chat
- Tasks
- Memory
- Skills
- Tools
- Workstation
- Meetings
- Activity
- Settings

The chat tab embeds the persisted worker conversation workflow. All other tabs
load from `GET /workers/:workerId/detail`, a read-only snapshot backed by the
canonical worker, domain, task, and skill services and persisted PostgreSQL
records.

## Snapshot boundaries

The endpoint returns up to 100 assigned tools, 50 recent active memory entries,
20 active workstation records, 50 meeting sessions, and 100 recent domain
events. Results are consistently ordered. It does not expose container IDs,
workspace volume names, workstation logs, audit metadata, or meeting metadata.

Worker lookup occurs before related queries, so missing workers return the
canonical worker-not-found response and malformed IDs fail request validation.

## Live status

The worker status shown in the hero is the canonical lifecycle state. Tasks,
workstations, and meetings show their persisted states; the UI does not infer
or simulate readiness. Refresh failures retain the last successful snapshot and
surface an operator-visible error.
