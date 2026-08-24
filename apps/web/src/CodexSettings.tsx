import { useCallback, useEffect, useState } from "react";
import { workforceApi, type CodexStatusView } from "./api.js";

const LOGIN_URL = /https:\/\/[^\s]+/gu;

function LoginOutput({ output }: { readonly output: string }) {
  const parts = output.split(LOGIN_URL);
  const links = output.match(LOGIN_URL) ?? [];
  return (
    <section className="codex-login-output" aria-live="polite">
      <h2>Codex login</h2>
      <pre>
        <code>
          {parts.map((part, index) => (
            <span key={`${index}-${part}`}>
              {part}
              {links[index] && (
                <a href={links[index]} target="_blank" rel="noreferrer">
                  {links[index]}
                </a>
              )}
            </span>
          ))}
        </code>
      </pre>
    </section>
  );
}

export function CodexSettings() {
  const [status, setStatus] = useState<CodexStatusView>();
  const [selectedModel, setSelectedModel] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<"login" | "logout" | "model">();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await workforceApi.codexStatus());
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to check Codex",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void refresh(), [refresh]);
  useEffect(() => {
    if (status?.model) setSelectedModel(status.model);
  }, [status?.model]);
  useEffect(() => {
    if (!status?.login.running) return;
    const timer = window.setInterval(() => void refresh(), 1_000);
    return () => window.clearInterval(timer);
  }, [refresh, status?.login.running]);

  const perform = useCallback(
    async (
      name: "login" | "logout" | "model",
      operation: () => Promise<unknown>,
    ) => {
      setAction(name);
      setError("");
      try {
        await operation();
        await refresh();
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : `Unable to ${name} Codex`,
        );
      } finally {
        setAction(undefined);
      }
    },
    [refresh],
  );

  return (
    <main className="settings-shell">
      <header className="topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>Settings / Codex runtime</nav>
        <a href="/">Workforce</a>
      </header>
      <section className="settings-content">
        <div className="dashboard-heading">
          <div>
            <span>Runtime settings</span>
            <h1>Codex</h1>
            <p>
              Manage the Codex CLI session and choose the model used behind
              worker chat.
            </p>
          </div>
          <button
            className="primary-action"
            type="button"
            onClick={() => void refresh()}
          >
            {loading ? "Checking…" : "Refresh status"}
          </button>
        </div>
        {error && (
          <p className="dashboard-error" role="alert">
            {error}
          </p>
        )}
        {status && (
          <section
            className="codex-settings-card"
            aria-label="Codex runtime status"
          >
            <div
              className={`codex-readiness ${status.ready ? "ready" : "not-ready"}`}
            >
              <i />
              <div>
                <strong>{status.ready ? "Ready" : "Needs attention"}</strong>
                <p>{status.message}</p>
              </div>
            </div>
            <dl>
              <div>
                <dt>Login</dt>
                <dd>
                  {status.loggedIn
                    ? `Logged in with ${status.authMethod}`
                    : "Not logged in"}
                </dd>
              </div>
              <div>
                <dt>Chat model</dt>
                <dd>{status.model}</dd>
              </div>
              <div>
                <dt>Reasoning</dt>
                <dd>{status.reasoningEffort}</dd>
              </div>
              <div>
                <dt>Chat enabled</dt>
                <dd>{status.enabled ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Sandbox</dt>
                <dd>{status.runtime.sandboxMode}</dd>
              </div>
              <div>
                <dt>Last checked</dt>
                <dd>{new Date(status.checkedAt).toLocaleString()}</dd>
              </div>
            </dl>
            <div className="codex-account-actions">
              {!status.loggedIn ? (
                <button
                  className="primary-action"
                  type="button"
                  disabled={status.login.running || action !== undefined}
                  onClick={() =>
                    void perform("login", workforceApi.startCodexLogin)
                  }
                >
                  {status.login.running
                    ? "Waiting for login…"
                    : action === "login"
                      ? "Starting login…"
                      : "Start Codex login"}
                </button>
              ) : (
                <button
                  className="secondary-action"
                  type="button"
                  disabled={action !== undefined}
                  onClick={() =>
                    void perform("logout", workforceApi.logoutCodex)
                  }
                >
                  {action === "logout" ? "Logging out…" : "Log out Codex CLI"}
                </button>
              )}
              <p>
                {status.loggedIn
                  ? "Logging out clears the credentials saved by the Codex CLI on this API host."
                  : "Complete the device flow shown below; status refreshes automatically."}
              </p>
            </div>
            <form
              className="codex-model-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!selectedModel || selectedModel === status.model) return;
                void perform("model", () =>
                  workforceApi.selectCodexModel(selectedModel),
                );
              }}
            >
              <label htmlFor="codex-chat-model">Worker chat model</label>
              <div>
                <select
                  id="codex-chat-model"
                  value={selectedModel}
                  disabled={status.models.length === 0 || action !== undefined}
                  onChange={(event) => setSelectedModel(event.target.value)}
                >
                  {status.models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
                <button
                  className="primary-action"
                  type="submit"
                  disabled={
                    !selectedModel ||
                    selectedModel === status.model ||
                    action !== undefined
                  }
                >
                  {action === "model" ? "Saving…" : "Use model"}
                </button>
              </div>
              <p>
                {status.models.find((model) => model.id === selectedModel)
                  ?.description ?? "Model catalog unavailable."}
              </p>
            </form>
            {status.login.output && (
              <LoginOutput output={status.login.output} />
            )}
          </section>
        )}
      </section>
    </main>
  );
}
