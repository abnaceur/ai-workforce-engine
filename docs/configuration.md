# Configuration

`@1122/config` is the typed configuration boundary for platform processes. Every executable service must call `validateProcessConfig()` at startup before opening listeners or accepting work. Invalid configuration throws `ConfigValidationError` with all detected issues so the process fails fast.

## Environments

`NODE_ENV` is required and accepts exactly:

- `development`
- `test`
- `production`

There is no silent fallback to development.

## Variables

| Variable                    | Required   | Default                                                        | Purpose                                                                                       |
| --------------------------- | ---------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | Always     | None                                                           | Selects the validated runtime environment.                                                    |
| `WORKFORCE_HOST`            | No         | `127.0.0.1`                                                    | Listener host for platform HTTP services.                                                     |
| `WORKFORCE_PORT`            | No         | `1122`                                                         | Listener port; must be an integer from 1 through 65535.                                       |
| `LOG_LEVEL`                 | No         | `debug` in development, `silent` in test, `info` in production | Structured-log threshold.                                                                     |
| `SKILLS_ROOT`               | No         | `skills`                                                       | Filesystem root containing loadable `SKILL.md` definitions.                                   |
| `WORKFORCE_INTERNAL_SECRET` | Production | None                                                           | Internal signing/authentication secret; when supplied it must contain at least 32 characters. |

Secrets must be injected through the process environment or the deployment platform's secrets mechanism. They must not be placed in committed files, command-line arguments, prompts, task context, or logs.

## Safe startup diagnostics

Use `getSafeConfigSummary(config)` when logging validated startup configuration. It reports only whether the internal secret is configured and never returns its value. `ConfigValidationError` also reports the variable name and constraint without echoing the rejected value.

Example:

```ts
import { getSafeConfigSummary, validateProcessConfig } from "@1122/config";

const config = validateProcessConfig();
logger.info(getSafeConfigSummary(config), "configuration validated");
```
