# Social Publishing

The `@1122/social` package provides a provider-independent boundary for:

- `publishPost()`
- `publishVideo()`
- `schedulePost()`
- `deletePost()`
- `getAnalytics()`

Providers publish a descriptor declaring scheduling, deletion, and analytics
capabilities. `SocialProviderRegistry` rejects malformed or duplicate provider
registrations, while `SocialPublishingService` validates every request and
provider response. Stable idempotency keys are required for every mutating
operation.

`HttpSocialPublishingProvider` is the production gateway adapter suitable for
an isolated provider integration such as Postiz. It requires HTTPS outside
explicit localhost tests, bounds request time, treats rate limits and server
errors as retryable, and does not expose its bearer token through request
contracts or errors.

## Worker tool boundary

Production worker execution uses the tools returned by
`createSocialPublishingTools()`:

```text
social.publish   permission: social.publish, approval required
social.schedule  permission: social.publish, approval required
social.delete    permission: social.publish, approval required
social.analytics permission: social.read
```

These tools must be registered with `ToolRegistry` and invoked with
`ToolExecutor`. The existing authorization layer denies missing permissions,
the PostgreSQL approval gate consumes an exact approved worker/task/run/action
approval once, and the tool executor records success, failure, or denial in the
immutable audit log.

Mounir and the marketing package contain no provider-specific publishing code.
The approved content pipeline supplies copy/media and stores the validated
publication receipt and analytics returned by this boundary.
