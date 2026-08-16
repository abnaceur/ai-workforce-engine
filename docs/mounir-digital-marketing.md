# Mounir Digital Marketing Domain

Mounir is the reference worker profile for the generic Digital Marketing
domain. His avatar, voice, runtime, and workstation defaults live in the
versioned `digital-marketing-agent` worker template; marketing behavior remains
in the independently versioned domain and skills.

## Responsibilities

The system seed configures the domain to:

- research AI trends;
- research topics relevant to 1122;
- develop content ideas;
- plan campaigns;
- prepare social posts;
- generate visual briefs;
- process video;
- review campaign analytics.

These values are persisted in `domains.responsibilities`, returned by the
domain and worker-detail APIs, shown on the worker Overview tab, and copied into
immutable domain-version snapshots.

## Operating target

The default enabled target is:

```json
{
  "metric": "content-opportunities",
  "value": 3,
  "period": "day",
  "enabled": true
}
```

The target is configuration, not a timer or fake task generator. Feature 44's
scheduling engine will consume active targets to create durable tasks. An
operator can version the target through `PATCH /domains/:id`; past versions
remain unchanged.

Publishing remains approval-gated by domain constraints and later publishing
workflows. The domain does not contain avatar or Three.js logic, and the worker
template does not contain marketing execution code.
