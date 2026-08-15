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

## Speech synthesis configuration

TTS remains optional for processes that do not synthesize audio. Supplying any provider, endpoint, or credential enables and validates the complete provider configuration.

| Variable              | Required                  | Default  | Purpose                                                                  |
| --------------------- | ------------------------- | -------- | ------------------------------------------------------------------------ |
| `TTS_PROVIDER`        | When TTS is configured    | None     | Registered provider identifier.                                          |
| `TTS_ENDPOINT`        | When TTS is configured    | None     | Absolute provider HTTP endpoint without credentials, query, or fragment. |
| `TTS_API_KEY`         | Configured production TTS | None     | Provider credential; 16–8192 characters.                                 |
| `TTS_MAX_CONCURRENCY` | No                        | `1`      | Simultaneous synthesis streams, from 1 through 32.                       |
| `TTS_TIMEOUT_MS`      | No                        | `120000` | Total synthesis/stream timeout, from 1000 through 900000 ms.             |

Configured production endpoints must use HTTPS. Safe diagnostics expose the provider ID, numeric limits, and configuration booleans—not the endpoint or credential value.

## Speech recognition configuration

STT remains optional for processes that do not transcribe audio. Supplying any provider, endpoint, or credential enables and validates the complete provider configuration.

| Variable              | Required                  | Default     | Purpose                                                                  |
| --------------------- | ------------------------- | ----------- | ------------------------------------------------------------------------ |
| `STT_PROVIDER`        | When STT is configured    | None        | Registered provider identifier.                                          |
| `STT_ENDPOINT`        | When STT is configured    | None        | Absolute provider HTTP endpoint without credentials, query, or fragment. |
| `STT_API_KEY`         | Configured production STT | None        | Provider credential; 16–8192 characters.                                 |
| `STT_MAX_CONCURRENCY` | No                        | `2`         | Simultaneous transcription streams, from 1 through 32.                   |
| `STT_TIMEOUT_MS`      | No                        | `300000`    | Total transcription timeout, from 1000 through 1800000 ms.               |
| `STT_MAX_AUDIO_BYTES` | No                        | `104857600` | Maximum declared or observed audio input, from 1024 through 1073741824.  |

Configured production endpoints must use HTTPS. Safe diagnostics never expose STT endpoints, credentials, transcript text, or audio.

## Codex provider configuration

`@1122/codex-adapter` validates provider configuration independently when the Codex runtime is composed. This avoids requiring AI credentials in platform processes that do not execute agent work.

| Variable                  | Required                          | Default           | Purpose                                                                                     |
| ------------------------- | --------------------------------- | ----------------- | ------------------------------------------------------------------------------------------- |
| `CODEX_MODEL`             | When the Codex adapter is enabled | None              | Explicit Codex model identifier recorded with usage metadata.                               |
| `CODEX_RUNTIME_PROFILES`  | No                                | `codex-default`   | Unique comma-separated runtime profiles accepted by the adapter.                            |
| `CODEX_WORKING_DIRECTORY` | No                                | Process cwd       | Git workspace supplied to Codex.                                                            |
| `CODEX_SANDBOX_MODE`      | No                                | `workspace-write` | `read-only` or `workspace-write`; unrestricted host mode is rejected.                       |
| `CODEX_REASONING_EFFORT`  | No                                | `medium`          | `minimal`, `low`, `medium`, `high`, or `xhigh`.                                             |
| `CODEX_NETWORK_ACCESS`    | No                                | `false`           | Enables workspace sandbox network access only when exactly `true`.                          |
| `CODEX_WEB_SEARCH_MODE`   | No                                | `disabled`        | `disabled`, `cached`, or `live`.                                                            |
| `CODEX_AUTH_MODE`         | Production                        | `api-key`         | `api-key` for injected service credentials or `host` for an explicitly provisioned session. |
| `CODEX_API_KEY`           | When auth mode is `api-key`       | None              | Secret passed internally to the SDK child; never serialized into context or telemetry.      |
| `CODEX_BASE_URL`          | No                                | SDK default       | HTTPS provider endpoint without embedded credentials, query parameters, or fragments.       |
| `CODEX_MAX_SECTION_BYTES` | No                                | `262144`          | Maximum serialized bytes for one context section.                                           |
| `CODEX_MAX_CONTEXT_BYTES` | No                                | `1048576`         | Maximum serialized bytes across all context sections.                                       |

The Codex subprocess receives an allowlisted environment rather than the complete platform environment. Use `getSafeCodexConfigSummary()` for startup logs; it reports only whether a key and custom endpoint are configured.

## Workstation manager configuration

The dedicated `@1122/workstation-manager` process validates these variables before opening its listener:

| Variable                     | Required | Default     | Purpose                                                   |
| ---------------------------- | -------- | ----------- | --------------------------------------------------------- |
| `WORKSTATION_MANAGER_HOST`   | No       | `127.0.0.1` | Dedicated manager listener interface.                     |
| `WORKSTATION_MANAGER_PORT`   | No       | `1125`      | Dedicated manager listener port.                          |
| `WORKSTATION_MANAGER_SECRET` | Always   | None        | Internal request token containing at least 32 characters. |

The secret is compared using a timing-safe operation, is sent only in the internal authentication header, and is never included in response bodies or client errors.

## Task queue configuration

`@1122/task-queue` validates its own Redis and execution policy when an orchestrator or task worker is composed. The Redis URL is required; its credentials are never included in validation errors or telemetry.

| Variable                          | Required | Default        | Purpose                                                            |
| --------------------------------- | -------- | -------------- | ------------------------------------------------------------------ |
| `TASK_QUEUE_REDIS_URL`            | Always   | None           | `redis://` or `rediss://` endpoint, optionally with database 0–15. |
| `TASK_QUEUE_NAME`                 | No       | `worker-tasks` | Durable primary queue name.                                        |
| `TASK_QUEUE_PREFIX`               | No       | `workforce`    | Redis key namespace.                                               |
| `TASK_QUEUE_CONCURRENCY`          | No       | `4`            | Per-worker-process concurrency, from 1 through 100.                |
| `TASK_QUEUE_ATTEMPTS`             | No       | `3`            | Maximum delivery attempts, from 1 through 20.                      |
| `TASK_QUEUE_BACKOFF_MS`           | No       | `1000`         | Initial exponential retry delay.                                   |
| `TASK_QUEUE_TIMEOUT_MS`           | No       | `900000`       | Cooperative handler timeout.                                       |
| `TASK_QUEUE_LOCK_MS`              | No       | `30000`        | BullMQ execution lock duration.                                    |
| `TASK_QUEUE_STALLED_INTERVAL_MS`  | No       | `30000`        | Stalled-job detection interval.                                    |
| `TASK_QUEUE_MAX_STALLED`          | No       | `1`            | Maximum stalled recoveries before failure.                         |
| `TASK_QUEUE_CANCELLATION_POLL_MS` | No       | `250`          | Active cancellation polling interval.                              |

Queue names and prefixes are restricted identifiers, and all numeric controls have hard upper and lower bounds. Configure Redis persistence and availability independently for the target environment.

## Safe startup diagnostics

Use `getSafeConfigSummary(config)` when logging validated startup configuration. It reports only whether the internal secret is configured and never returns its value. `ConfigValidationError` also reports the variable name and constraint without echoing the rejected value.

Example:

```ts
import { getSafeConfigSummary, validateProcessConfig } from "@1122/config";

const config = validateProcessConfig();
logger.info(getSafeConfigSummary(config), "configuration validated");
```
