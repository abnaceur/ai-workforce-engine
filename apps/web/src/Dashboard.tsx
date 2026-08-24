import { useCallback, useEffect, useState } from "react";
import type { Domain, Worker } from "@1122/worker-protocol";
import { workforceApi, type ChatTask } from "./api.js";
import { buildDashboardModel, type DashboardModel } from "./dashboard-model.js";

const empty = buildDashboardModel([], [], new Map());

export function Dashboard() {
  const [model, setModel] = useState<DashboardModel>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [workers, domains] = await Promise.all([
        workforceApi.workers(),
        workforceApi.domains(),
      ]);
      const taskEntries = await Promise.all(
        workers.map(
          async (worker): Promise<[string, readonly ChatTask[]]> => [
            worker.id,
            await workforceApi.tasks(worker.id),
          ],
        ),
      );
      setModel(
        buildDashboardModel(
          workers as readonly Worker[],
          domains as readonly Domain[],
          new Map(taskEntries),
        ),
      );
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to load workforce",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  if (loading) return <main className="loading">Loading workforce…</main>;
  return (
    <main className="dashboard-shell">
      <header className="topbar dashboard-topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>Workforce overview</nav>
        <a href="/?view=settings">Settings</a>
        <button aria-label="Refresh workforce" onClick={() => void refresh()}>
          ↻
        </button>
        <button aria-label="Operator account">OP</button>
      </header>
      <section className="dashboard-content">
        <div className="dashboard-heading">
          <div>
            <span>Operations</span>
            <h1>Workforce</h1>
            <p>Live worker, task, and workstation readiness.</p>
          </div>
          <div className="dashboard-heading-actions">
            <time>Refreshes every 15 seconds</time>
            <a className="primary-action" href="/?view=create-worker">
              Create worker
            </a>
          </div>
        </div>
        {error && (
          <p className="dashboard-error" role="alert">
            {error}
          </p>
        )}
        <section className="summary-grid" aria-label="Workforce summary">
          {Object.entries(model.summary).map(([label, value]) => (
            <article key={label} data-summary={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </article>
          ))}
        </section>
        <section className="worker-grid" aria-label="Workers">
          {model.workers.map(({ worker, domain, currentTask }) => (
            <a
              className="worker-card"
              href={`/?view=worker&worker=${encodeURIComponent(worker.id)}`}
              key={worker.id}
            >
              <div className="worker-portrait">
                {worker.avatarId ? (
                  <img
                    src={`/avatars/${worker.avatarId}/previews/front.png`}
                    alt=""
                  />
                ) : (
                  <span>{worker.name.slice(0, 2).toUpperCase()}</span>
                )}
                <b className={`status status-${worker.status}`}>
                  {worker.status}
                </b>
              </div>
              <div className="worker-card-body">
                <h2>{worker.name}</h2>
                <p>{worker.role}</p>
                <dl>
                  <div>
                    <dt>Domain</dt>
                    <dd>{domain}</dd>
                  </div>
                  <div>
                    <dt>Current task</dt>
                    <dd>{currentTask?.title ?? "No active task"}</dd>
                  </div>
                  <div>
                    <dt>Workstation</dt>
                    <dd>
                      {worker.workstationProfileId
                        ? `Configured · ${worker.workstationProfileId}`
                        : "Not configured"}
                    </dd>
                  </div>
                  <div>
                    <dt>Last activity</dt>
                    <dd>{new Date(worker.updatedAt).toLocaleString()}</dd>
                  </div>
                </dl>
              </div>
            </a>
          ))}
          {model.workers.length === 0 && (
            <div className="dashboard-empty">No workers have been created.</div>
          )}
        </section>
      </section>
    </main>
  );
}
