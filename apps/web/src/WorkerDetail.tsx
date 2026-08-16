import { useCallback, useEffect, useState, type ReactNode } from "react";
import { workforceApi, type WorkerDetailView } from "./api.js";
import { WorkerChat } from "./App.js";

const TABS = [
  "overview",
  "chat",
  "tasks",
  "memory",
  "skills",
  "tools",
  "workstation",
  "meetings",
  "activity",
  "settings",
] as const;
type Tab = (typeof TABS)[number];

function selectedTab(value: string | null): Tab {
  return TABS.includes(value as Tab) ? (value as Tab) : "overview";
}

function date(value: string | undefined): string {
  return value ? new Date(value).toLocaleString() : "Not recorded";
}

function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="detail-empty">{children}</p>;
}

function Chips({ values }: { readonly values: readonly string[] }) {
  if (values.length === 0) return <span className="muted">None</span>;
  return (
    <span className="chips">
      {values.map((value) => (
        <b key={value}>{value}</b>
      ))}
    </span>
  );
}

function Overview({ detail }: { readonly detail: WorkerDetailView }) {
  const active = detail.tasks.filter(({ status }) =>
    ["queued", "running", "waiting"].includes(status),
  );
  return (
    <div className="detail-overview">
      <section className="detail-metrics" aria-label="Worker summary">
        <article>
          <strong>{active.length}</strong>
          <span>Active tasks</span>
        </article>
        <article>
          <strong>{detail.skills.length}</strong>
          <span>Skills</span>
        </article>
        <article>
          <strong>{detail.tools.length}</strong>
          <span>Tools</span>
        </article>
        <article>
          <strong>{detail.memory.length}</strong>
          <span>Recent memories</span>
        </article>
      </section>
      <div className="detail-columns">
        <section className="detail-card">
          <h2>Assignment</h2>
          <dl className="detail-list">
            <div>
              <dt>Domain</dt>
              <dd>{detail.domain.name}</dd>
            </div>
            <div>
              <dt>Runtime</dt>
              <dd>{detail.worker.runtimeProfileId}</dd>
            </div>
            <div>
              <dt>Workstation</dt>
              <dd>{detail.worker.workstationProfileId ?? "Not configured"}</dd>
            </div>
            <div>
              <dt>Last activity</dt>
              <dd>{date(String(detail.worker.updatedAt))}</dd>
            </div>
          </dl>
        </section>
        <section className="detail-card">
          <h2>Recent activity</h2>
          {detail.activity.slice(0, 5).map((event) => (
            <div className="activity-row" key={event.id}>
              <b>{event.type}</b>
              <time>{date(event.occurredAt)}</time>
            </div>
          ))}
          {detail.activity.length === 0 && <Empty>No activity recorded.</Empty>}
        </section>
      </div>
      <div className="detail-columns">
        <section className="detail-card">
          <h2>Responsibilities</h2>
          <Chips values={detail.domain.responsibilities ?? []} />
        </section>
        <section className="detail-card">
          <h2>Operating targets</h2>
          {(detail.domain.targets ?? []).map((target) => (
            <div className="activity-row" key={target.metric}>
              <b>{target.metric.replaceAll("-", " ")}</b>
              <span>
                {target.enabled
                  ? `${target.value} / ${target.period}`
                  : "Disabled"}
              </span>
            </div>
          ))}
          {(detail.domain.targets ?? []).length === 0 && (
            <Empty>No operating targets configured.</Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function TabContent({
  tab,
  detail,
}: {
  readonly tab: Tab;
  readonly detail: WorkerDetailView;
}) {
  if (tab === "overview") return <Overview detail={detail} />;
  if (tab === "chat")
    return <WorkerChat initialWorker={detail.worker} embedded />;
  if (tab === "tasks")
    return detail.tasks.length ? (
      <div className="record-list">
        {detail.tasks.map((task) => (
          <article className="record" key={task.id}>
            <header>
              <h2>{task.title}</h2>
              <b className={`record-status status-${task.status}`}>
                {task.status}
              </b>
            </header>
            <p>{task.objective}</p>
            <footer>
              Priority {task.priority} · Updated {date(task.updatedAt)}
            </footer>
          </article>
        ))}
      </div>
    ) : (
      <Empty>No tasks assigned.</Empty>
    );
  if (tab === "memory")
    return detail.memory.length ? (
      <div className="record-list">
        {detail.memory.map((entry) => (
          <article className="record" key={entry.id}>
            <header>
              <h2>{entry.class.replace("_", " ")}</h2>
              <b>{Math.round(entry.importance * 100)}% importance</b>
            </header>
            <p>{entry.content}</p>
            <Chips values={entry.tags} />
            <footer>
              {entry.source} · {date(entry.createdAt)}
            </footer>
          </article>
        ))}
      </div>
    ) : (
      <Empty>No persisted memory entries.</Empty>
    );
  if (tab === "skills")
    return detail.skills.length ? (
      <div className="record-grid">
        {detail.skills.map((skill) => (
          <article className="record" key={skill.id}>
            <header>
              <h2>{skill.name}</h2>
              <b>v{skill.version}</b>
            </header>
            <p>{skill.description}</p>
            <h3>Allowed tools</h3>
            <Chips values={skill.allowedTools} />
          </article>
        ))}
      </div>
    ) : (
      <Empty>No skills assigned.</Empty>
    );
  if (tab === "tools")
    return detail.tools.length ? (
      <div className="record-grid">
        {detail.tools.map((tool) => (
          <article className="record" key={tool.id}>
            <header>
              <h2>{tool.name}</h2>
              <b>v{tool.version}</b>
            </header>
            <p>{tool.description}</p>
            <h3>Granted permissions</h3>
            <Chips values={tool.assignedPermissions} />
            <footer>Assigned {date(tool.assignedAt)}</footer>
          </article>
        ))}
      </div>
    ) : (
      <Empty>No tools assigned. Permission remains denied by default.</Empty>
    );
  if (tab === "workstation")
    return detail.workstations.length ? (
      <div className="workstation-inspector">
        <section className="workstation-toolbar" aria-label="Inspection mode">
          <div>
            <b>Read-only inspection</b>
            <span>Remote control is disabled</span>
          </div>
          <strong>{detail.workstationInspection.currentApplication}</strong>
        </section>
        <div className="workstation-panels">
          <section className="detail-card">
            <h2>Current task</h2>
            <p>
              {detail.workstationInspection.currentTask?.title ??
                "No active task"}
            </p>
            <small>
              {detail.workstationInspection.currentTask?.objective ??
                "The workstation is idle."}
            </small>
          </section>
          <section className="detail-card">
            <h2>Applications</h2>
            <div className="activity-row">
              <b>Browser</b>
              <span>
                {detail.workstationInspection.browser.active
                  ? "Active"
                  : "Inactive"}
              </span>
            </div>
            <div className="activity-row">
              <b>Terminal</b>
              <span>
                {detail.workstationInspection.terminal.active
                  ? "Active"
                  : "Inactive"}
              </span>
            </div>
          </section>
        </div>
        <section className="detail-card">
          <h2>Recent audited activity</h2>
          {detail.workstationInspection.activity.slice(0, 10).map((entry) => (
            <div className="activity-row" key={entry.id}>
              <b>{entry.toolName}</b>
              <span>
                {entry.result} · {date(entry.createdAt)}
              </span>
            </div>
          ))}
          {detail.workstationInspection.activity.length === 0 && (
            <Empty>No tool activity recorded.</Empty>
          )}
        </section>
        <section className="detail-card">
          <h2>Recent workspace files</h2>
          {detail.workstationInspection.recentFiles.slice(0, 10).map((file) => (
            <div className="workspace-file" key={file.id}>
              <b>{file.path}</b>
              <span>
                {file.mediaType} · {file.source} · {file.sizeBytes} bytes
              </span>
            </div>
          ))}
          {detail.workstationInspection.recentFiles.length === 0 && (
            <Empty>No workspace files recorded.</Empty>
          )}
        </section>
        <div className="record-list">
          {detail.workstations.map((workstation) => (
            <article className="record" key={workstation.id}>
              <header>
                <h2>{workstation.profileId}</h2>
                <b className={`record-status status-${workstation.status}`}>
                  {workstation.status}
                </b>
              </header>
              <dl className="detail-list">
                <div>
                  <dt>Updated</dt>
                  <dd>{date(workstation.updatedAt)}</dd>
                </div>
                <div>
                  <dt>Resource limits</dt>
                  <dd>{JSON.stringify(workstation.resourceLimits)}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </div>
    ) : (
      <Empty>No workstation has been provisioned.</Empty>
    );
  if (tab === "meetings")
    return detail.meetings.length ? (
      <div className="record-list">
        {detail.meetings.map((meeting) => (
          <article className="record" key={meeting.id}>
            <header>
              <h2>{meeting.objective ?? meeting.externalMeetingId}</h2>
              <b className={`record-status status-${meeting.status}`}>
                {meeting.status}
              </b>
            </header>
            <p>
              {meeting.provider} · {meeting.externalMeetingId}
            </p>
            <footer>Scheduled {date(meeting.scheduledAt)}</footer>
          </article>
        ))}
      </div>
    ) : (
      <Empty>No meeting sessions recorded.</Empty>
    );
  if (tab === "activity")
    return detail.activity.length ? (
      <ol className="activity-list">
        {detail.activity.map((event) => (
          <li key={event.id}>
            <i />
            <div>
              <b>{event.type}</b>
              <span>
                Sequence {event.sequence}
                {event.taskId ? ` · Task ${event.taskId.slice(0, 8)}` : ""}
              </span>
            </div>
            <time>{date(event.occurredAt)}</time>
          </li>
        ))}
      </ol>
    ) : (
      <Empty>No activity recorded.</Empty>
    );
  return (
    <section className="detail-card settings-card">
      <h2>Worker configuration</h2>
      <dl className="detail-list">
        {[
          ["Worker ID", detail.worker.id],
          ["Slug", detail.worker.slug],
          ["Avatar", detail.worker.avatarId ?? "Not configured"],
          ["Voice", detail.worker.voiceId ?? "Not configured"],
          ["Runtime", detail.worker.runtimeProfileId],
          [
            "Workstation profile",
            detail.worker.workstationProfileId ?? "Not configured",
          ],
          ["Created", date(String(detail.worker.createdAt))],
          ["Updated", date(String(detail.worker.updatedAt))],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function WorkerDetail() {
  const query = new URLSearchParams(window.location.search);
  const workerId = query.get("worker") ?? "";
  const [tab, setTab] = useState(() => selectedTab(query.get("tab")));
  const [detail, setDetail] = useState<WorkerDetailView>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!workerId) {
      setError("A worker must be selected");
      setLoading(false);
      return;
    }
    try {
      setDetail(await workforceApi.detail(workerId));
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Worker detail unavailable",
      );
    } finally {
      setLoading(false);
    }
  }, [workerId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    const navigate = () =>
      setTab(
        selectedTab(new URLSearchParams(window.location.search).get("tab")),
      );
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, []);

  if (loading) return <main className="loading">Loading worker…</main>;
  if (!detail)
    return (
      <main className="loading error">{error || "Worker unavailable"}</main>
    );
  const { worker, domain } = detail;
  return (
    <main className="detail-shell">
      <header className="topbar detail-topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>
          <a href="/">Workers</a> <b>/</b> {worker.name}
        </nav>
        <button aria-label="Refresh worker" onClick={() => void refresh()}>
          ↻
        </button>
        <button aria-label="Operator account">OP</button>
      </header>
      <section className="detail-hero">
        {worker.avatarId === "mounir" ? (
          <img
            src="/avatars/mounir/thumbnail/mounir.webp"
            alt={`${worker.name} avatar`}
          />
        ) : (
          <div className="detail-avatar-fallback">
            {worker.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div>
          <span className={`status status-${worker.status}`}>
            {worker.status}
          </span>
          <h1>{worker.name}</h1>
          <p>
            {worker.role} · {domain.name}
          </p>
          {worker.description && <small>{worker.description}</small>}
        </div>
        <div className="detail-hero-actions">
          {worker.status === "draft" && (
            <a
              href={`/?view=recruit-worker&worker=${encodeURIComponent(worker.id)}`}
            >
              Recruit worker
            </a>
          )}
          <a
            className="primary-action"
            href={`/?view=worker&worker=${encodeURIComponent(worker.id)}&tab=chat`}
          >
            Chat with {worker.name}
          </a>
        </div>
      </section>
      <nav className="detail-tabs" aria-label="Worker detail">
        {TABS.map((item) => (
          <a
            aria-current={item === tab ? "page" : undefined}
            href={`/?view=worker&worker=${encodeURIComponent(worker.id)}&tab=${item}`}
            key={item}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              window.history.pushState({}, "", event.currentTarget.href);
              setTab(item);
            }}
          >
            {item}
          </a>
        ))}
      </nav>
      <section className={`detail-content detail-${tab}`}>
        {error && (
          <p className="dashboard-error" role="alert">
            {error}
          </p>
        )}
        <TabContent detail={detail} tab={tab} />
      </section>
    </main>
  );
}
