# Marketing Research Pipeline

`@1122/marketing` implements Mounir's source-grounded research pipeline without
coupling it to the worker, avatar, browser, or AI-runtime packages.

## Flow

```text
collect sources → canonicalize → deduplicate → evaluate relevance
→ score opportunity → map to 1122 → persist brief and evidence
```

`ResearchSourceCollector` is the collection boundary. The API uses
`SubmittedResearchSourceCollector` for evidence already retrieved by an
operator or approved tool. Feature 46 can add a restricted browser collector
without changing scoring or persistence.

Run research with:

```text
POST /workers/:workerId/marketing/research
```

The body contains an objective and one or more sources with URL, title,
excerpt, retrieval/publication timestamps, and source confidence. `targetCount`
is optional: when absent, the service reads the worker domain's enabled
`content-opportunities` target (three per day for Mounir). A caller may provide
a lower or different explicit count for a bounded task.

## Evidence guarantees

- Only HTTP(S) source references are accepted; the pipeline does not fetch
  submitted URLs.
- Tracking parameters and fragments are removed before canonical comparison.
- Canonical URL duplicates and identical title/excerpt content are removed.
- Invalid/future timestamps and unbounded confidence values are rejected.
- An opportunity is created only when it meets the configured relevance
  threshold and retains at least one persisted evidence link.
- Opportunity summaries reproduce the submitted source excerpt. The engine
  does not invent facts or claim that submitted evidence is independently
  verified.
- Mapping text is explicitly phrased as potential relevance to the requested
  1122 objective.

The deterministic opportunity score combines objective-term overlap, declared
source confidence, and publication recency. Both per-opportunity and whole-run
reasoning summaries are persisted.

## Persistence and authorization

Runs, unique sources, opportunities, and opportunity/source links are stored in
separate PostgreSQL tables. Research is restricted to active workers assigned
to the active Digital Marketing domain. A related task, when supplied, must
belong to that worker. The completed run writes an immutable
`marketing.research.complete` audit record with source, opportunity, and target
counts.
