import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  workforceApi,
  type CreationAvatar,
  type WorkerDetailView,
  type WorkerRemoteServerView,
} from "./api.js";
import { WorkerChat } from "./App.js";
import { MounirUpdate } from "./MounirUpdate.js";
import type { RemoteAgentTaskView } from "./api.js";
import type {
  WorkerEnvironmentId,
  WorkerLanguageCode,
} from "@1122/worker-protocol";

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

function Tasks({ detail }: { readonly detail: WorkerDetailView }) {
  const [available, setAvailable] = useState<readonly RemoteAgentTaskView[]>(
    [],
  );
  const [dispatching, setDispatching] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void workforceApi
      .agentTasks(detail.worker.id)
      .then(setAvailable)
      .catch(() => setAvailable([]));
  }, [detail.worker.id]);

  return (
    <div className="worker-task-sections">
      {available.length > 0 && (
        <section className="detail-card">
          <h2>Available agent tasks</h2>
          <p>Predefined by the connected digital-marketing agent.</p>
          <div className="record-grid">
            {available.map((task) => (
              <article className="record" key={task.id}>
                <h3>{task.label}</h3>
                <p>{task.description}</p>
                <button
                  type="button"
                  disabled={Boolean(dispatching)}
                  onClick={() => {
                    setDispatching(task.id);
                    setNotice("");
                    void workforceApi
                      .dispatchAgentTask(detail.worker.id, task.id)
                      .then((result) =>
                        setNotice(
                          `${result.task.label} accepted as ${result.workflowId}.`,
                        ),
                      )
                      .catch((reason) =>
                        setNotice(
                          reason instanceof Error
                            ? reason.message
                            : "Task dispatch failed",
                        ),
                      )
                      .finally(() => setDispatching(""));
                  }}
                >
                  {dispatching === task.id ? "Sending…" : "Send task"}
                </button>
              </article>
            ))}
          </div>
          {notice && <p role="status">{notice}</p>}
        </section>
      )}
      {detail.tasks.length ? (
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
      )}
    </div>
  );
}

function RemoteServerSettings({ workerId }: { readonly workerId: string }) {
  const [configuration, setConfiguration] = useState<WorkerRemoteServerView>();
  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [reportPath, setReportPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const apply = useCallback((value: WorkerRemoteServerView) => {
    setConfiguration(value);
    setHost(value.host ?? "");
    setUsername(value.username ?? "");
    setReportPath(value.reportPath ?? "");
  }, []);

  useEffect(() => {
    void workforceApi
      .remoteServer(workerId)
      .then(apply)
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Remote server configuration could not be loaded.",
        ),
      );
  }, [apply, workerId]);

  const generateKey = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      apply(await workforceApi.ensureRemoteServerIdentity(workerId));
      setNotice("SSH public key is ready to install on the target server.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The SSH identity could not be created.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="detail-card remote-server-settings">
      <header>
        <div>
          <span>Remote updates</span>
          <h2>SSH server access</h2>
        </div>
        {configuration?.configured && <b>Configured</b>}
      </header>
      <p>
        Install this worker’s public key in the target account’s
        <code> authorized_keys</code> file. The private key is retained by the
        workforce API and is never shown here.
      </p>

      {configuration?.publicKey ? (
        <div className="remote-public-key">
          <label htmlFor="worker-ssh-public-key">Worker public key</label>
          <textarea
            id="worker-ssh-public-key"
            value={configuration.publicKey}
            readOnly
            rows={3}
            spellCheck={false}
          />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard
                .writeText(configuration.publicKey ?? "")
                .then(() => setNotice("Public key copied."))
                .catch(() => setError("Copy failed. Select the key manually."));
            }}
          >
            Copy public key
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void generateKey()}
        >
          {busy ? "Generating…" : "Generate SSH public key"}
        </button>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          setNotice("");
          void workforceApi
            .configureRemoteServer(workerId, { host, username, reportPath })
            .then((value) => {
              apply(value);
              setNotice("Remote server configuration saved.");
            })
            .catch((reason) =>
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Remote server configuration could not be saved.",
              ),
            )
            .finally(() => setBusy(false));
        }}
      >
        <label htmlFor="worker-remote-host">Target server IP address</label>
        <input
          id="worker-remote-host"
          value={host}
          onChange={(event) => setHost(event.target.value)}
          placeholder="203.0.113.10"
          required
          spellCheck={false}
        />
        <label htmlFor="worker-remote-username">Target server username</label>
        <input
          id="worker-remote-username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="reports"
          required
          pattern="[A-Za-z_][A-Za-z0-9._-]{0,63}"
          spellCheck={false}
        />
        <label htmlFor="worker-remote-report-path">Report path</label>
        <input
          id="worker-remote-report-path"
          value={reportPath}
          onChange={(event) => setReportPath(event.target.value)}
          placeholder="/var/lib/worker/reports/latest.json"
          required
          pattern="/.*"
          spellCheck={false}
        />
        <small>
          The worker will use this absolute remote path when retrieving update
          reports.
        </small>
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save remote access"}
        </button>
      </form>
      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}

function AvatarSettings({
  detail,
  onSaved,
}: {
  readonly detail: WorkerDetailView;
  readonly onSaved: () => Promise<void>;
}) {
  const [avatars, setAvatars] = useState<readonly CreationAvatar[]>([]);
  const [selected, setSelected] = useState(detail.worker.avatarId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void workforceApi
      .creationCatalog()
      .then((catalog) => {
        if (active) setAvatars(catalog.avatars);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Avatar list unavailable",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  const save = async () => {
    if (!selected || selected === detail.worker.avatarId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await workforceApi.updateWorker(detail.worker.id, { avatarId: selected });
      await onSaved();
      const avatar = avatars.find(({ id }) => id === selected);
      setNotice(`${avatar?.name ?? "Avatar"} is now assigned to this worker.`);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Avatar could not be saved",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="detail-card settings-card avatar-settings-card">
      <header>
        <div>
          <h2>Avatar</h2>
          <p>
            Select the character used on this worker page and in voice mode.
          </p>
        </div>
      </header>
      <div
        className="avatar-selection"
        role="radiogroup"
        aria-label="Worker avatar"
      >
        {avatars.map((avatar) => (
          <label
            className={selected === avatar.id ? "selected" : ""}
            key={avatar.id}
          >
            <input
              type="radio"
              name="worker-avatar"
              value={avatar.id}
              checked={selected === avatar.id}
              onChange={() => setSelected(avatar.id)}
            />
            <span className="avatar-selection-preview">
              {avatar.thumbnail ? (
                <img src={avatar.thumbnail} alt="" />
              ) : (
                avatar.name.slice(0, 2).toUpperCase()
              )}
            </span>
            <span>
              <b>{avatar.name}</b>
              <small>
                Version {avatar.version} · {avatar.license}
              </small>
            </span>
          </label>
        ))}
      </div>
      <button
        className="primary-action"
        type="button"
        disabled={busy || !selected || selected === detail.worker.avatarId}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Use selected avatar"}
      </button>
      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}

const WORKER_LANGUAGES: readonly {
  readonly code: WorkerLanguageCode;
  readonly name: string;
  readonly detail: string;
}[] = [
  { code: "en", name: "English", detail: "English responses and recognition" },
  {
    code: "ar",
    name: "العربية الفصحى — Modern Standard Arabic",
    detail: "Formal Arabic responses and Arabic recognition",
  },
  {
    code: "ar-AE",
    name: "العربية الإماراتية — Emirati Arabic",
    detail: "Professional UAE dialect responses and Arabic recognition",
  },
];

function LanguageSettings({
  detail,
  onSaved,
}: {
  readonly detail: WorkerDetailView;
  readonly onSaved: () => Promise<void>;
}) {
  const current = detail.worker.languageCode ?? "en";
  const [selected, setSelected] = useState<WorkerLanguageCode>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const save = async () => {
    if (selected === current) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await workforceApi.updateWorker(detail.worker.id, {
        languageCode: selected,
      });
      await onSaved();
      const language = WORKER_LANGUAGES.find(({ code }) => code === selected);
      setNotice(`${language?.name ?? selected} is now this worker's language.`);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Language could not be saved",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="detail-card settings-card language-settings-card">
      <header>
        <div>
          <h2>Language</h2>
          <p>
            Select the language Codex uses for this worker's responses and voice
            recognition.
          </p>
        </div>
      </header>
      <label htmlFor="worker-language">Worker language</label>
      <select
        id="worker-language"
        value={selected}
        onChange={(event) =>
          setSelected(event.target.value as WorkerLanguageCode)
        }
      >
        {WORKER_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.name}
          </option>
        ))}
      </select>
      <small>
        {WORKER_LANGUAGES.find(({ code }) => code === selected)?.detail}
      </small>
      <button
        className="primary-action"
        type="button"
        disabled={busy || selected === current}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Save language"}
      </button>
      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}

const WORKER_ENVIRONMENTS: readonly {
  readonly id: WorkerEnvironmentId;
  readonly name: string;
  readonly detail: string;
}[] = [
  {
    id: "workspace-1122",
    name: "1122 Workspace",
    detail: "A furnished office with a desk, chair, and branded 1122 laptop.",
  },
  {
    id: "studio",
    name: "Portrait Studio",
    detail: "A clean background focused entirely on the worker avatar.",
  },
];

function EnvironmentSettings({
  detail,
  onSaved,
}: {
  readonly detail: WorkerDetailView;
  readonly onSaved: () => Promise<void>;
}) {
  const current = detail.worker.environmentId ?? "workspace-1122";
  const [selected, setSelected] = useState<WorkerEnvironmentId>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const save = async () => {
    if (selected === current) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await workforceApi.updateWorker(detail.worker.id, {
        environmentId: selected,
      });
      await onSaved();
      const environment = WORKER_ENVIRONMENTS.find(({ id }) => id === selected);
      setNotice(
        `${environment?.name ?? selected} is now this worker's environment.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Environment could not be saved",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="detail-card settings-card environment-settings-card">
      <header>
        <div>
          <h2>AI worker environment</h2>
          <p>Select where this worker appears during voice conversations.</p>
        </div>
      </header>
      <div
        className="environment-selection"
        role="radiogroup"
        aria-label="AI worker environment"
      >
        {WORKER_ENVIRONMENTS.map((environment) => (
          <label
            className={selected === environment.id ? "selected" : ""}
            key={environment.id}
          >
            <input
              type="radio"
              name="worker-environment"
              value={environment.id}
              checked={selected === environment.id}
              onChange={() => setSelected(environment.id)}
            />
            <span
              className={`environment-preview environment-preview-${environment.id}`}
              aria-hidden="true"
            >
              {environment.id === "workspace-1122" && (
                <>
                  <i className="environment-desk" />
                  <i className="environment-laptop">1122</i>
                </>
              )}
            </span>
            <span>
              <b>{environment.name}</b>
              <small>{environment.detail}</small>
            </span>
          </label>
        ))}
      </div>
      <p className="environment-camera-hint">
        In voice mode: drag to rotate, right-drag to move, and use the mouse
        wheel to zoom.
      </p>
      <button
        className="primary-action"
        type="button"
        disabled={busy || selected === current}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Use selected environment"}
      </button>
      {error && (
        <p className="dashboard-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}

function WorkerSettings({
  detail,
  onSaved,
}: {
  readonly detail: WorkerDetailView;
  readonly onSaved: () => Promise<void>;
}) {
  return (
    <div className="worker-settings-sections">
      <AvatarSettings detail={detail} onSaved={onSaved} />
      <EnvironmentSettings detail={detail} onSaved={onSaved} />
      <LanguageSettings detail={detail} onSaved={onSaved} />
      <section className="detail-card settings-card">
        <h2>Worker configuration</h2>
        <dl className="detail-list">
          {[
            ["Worker ID", detail.worker.id],
            ["Slug", detail.worker.slug],
            ["Avatar", detail.worker.avatarId ?? "Not configured"],
            ["Voice", detail.worker.voiceId ?? "Not configured"],
            ["Language", detail.worker.languageCode ?? "en"],
            ["Environment", detail.worker.environmentId ?? "workspace-1122"],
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
      <RemoteServerSettings workerId={detail.worker.id} />
    </div>
  );
}

function TabContent({
  tab,
  detail,
  onWorkerUpdated,
}: {
  readonly tab: Tab;
  readonly detail: WorkerDetailView;
  readonly onWorkerUpdated: () => Promise<void>;
}) {
  if (tab === "overview") return <Overview detail={detail} />;
  if (tab === "chat")
    return <WorkerChat initialWorker={detail.worker} embedded />;
  if (tab === "tasks") return <Tasks detail={detail} />;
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
  return <WorkerSettings detail={detail} onSaved={onWorkerUpdated} />;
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
        {worker.avatarId ? (
          <img
            src={`/avatars/${worker.avatarId}/previews/front.png`}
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
          {worker.avatarId && (
            <a
              className="talk-avatar-action"
              href={`/?view=voice&worker=${encodeURIComponent(worker.id)}`}
            >
              Talk to {worker.name}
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
      {worker.avatarId && <MounirUpdate worker={worker} />}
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
        <TabContent detail={detail} tab={tab} onWorkerUpdated={refresh} />
      </section>
    </main>
  );
}
