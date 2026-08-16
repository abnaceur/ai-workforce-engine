# Workforce Dashboard

The workforce dashboard is the default web route (`/`). It presents current
operator-facing readiness using the canonical worker, domain, and task APIs.

## Summary

The summary reports total workers, working workers, ready or idle workers,
waiting workers, meeting workers, paused workers, errors, active tasks, and
workers with configured workstation profiles. Active tasks are tasks in
`queued`, `running`, or `waiting` state.

Workstation counts intentionally mean configured workstation profiles. The UI
does not infer a running container when no live workstation-status endpoint is
available.

## Worker cards

Each card shows the worker avatar or initials, identity, role, domain, status,
first active task, workstation profile, and last activity. Cards link to the
operator chat at `/?view=chat&worker=<workerId>`.

The dashboard refreshes every 15 seconds and also exposes a manual refresh
control. A failed refresh retains the last successful view and displays the
error to the operator.

## Validation

The dashboard model has unit coverage for status aggregation, active-task
selection, domain fallback, workstation readiness, ordering, and the empty
state. Browser coverage validates API rendering and worker navigation.
