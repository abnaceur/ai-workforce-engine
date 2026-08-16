import { useEffect, useState } from "react";
import type { Worker } from "@1122/worker-protocol";
import {
  ApiError,
  workforceApi,
  type RecruitmentView,
  type WorkerDetailView,
} from "./api.js";

export function WorkerRecruitment() {
  const search = new URLSearchParams(window.location.search);
  const workerId = search.get("worker") ?? "";
  const [detail, setDetail] = useState<WorkerDetailView>();
  const [recruitment, setRecruitment] = useState<RecruitmentView>();
  const [worker, setWorker] = useState<Worker>();
  const [jobDescription, setJobDescription] = useState("");
  const [templateId, setTemplateId] = useState(search.get("template") ?? "");
  const [workerProfileId, setWorkerProfileId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const loaded = await workforceApi.detail(workerId);
        setDetail(loaded);
        setWorker(loaded.worker);
        setJobDescription(loaded.worker.description ?? "");
        try {
          const current = await workforceApi.recruitment(workerId);
          setRecruitment(current);
          setJobDescription(current.jobDescription);
          setTemplateId(current.templateId ?? "");
          setWorkerProfileId(current.workerProfileId ?? "");
        } catch (reason) {
          if (!(reason instanceof ApiError) || reason.status !== 404)
            throw reason;
        }
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : "Recruitment unavailable",
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [workerId]);

  const perform = async (operation: () => Promise<RecruitmentView>) => {
    setBusy(true);
    setError("");
    try {
      setRecruitment(await operation());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  };
  const start = () =>
    perform(() =>
      workforceApi.startRecruitment(workerId, {
        jobDescription,
        ...(templateId ? { templateId } : {}),
        ...(workerProfileId ? { workerProfileId } : {}),
      }),
    );
  const hire = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await workforceApi.hireRecruitment(workerId);
      setRecruitment(result.recruitment);
      setWorker(result.worker);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Hiring failed");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <main className="loading">Loading recruitment…</main>;
  if (!detail || !worker)
    return (
      <main className="loading error">{error || "Worker unavailable"}</main>
    );
  return (
    <main className="recruitment-shell">
      <header className="topbar detail-topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>
          <a href="/">Workers</a> <b>/</b> {worker.name} <b>/</b> Recruitment
        </nav>
        <button aria-label="Operator account">OP</button>
      </header>
      <section className="recruitment-content">
        <header className="recruitment-heading">
          <div>
            <span>Candidate</span>
            <h1>{worker.name}</h1>
            <p>
              {worker.role} · {detail.domain.name}
            </p>
          </div>
          <b
            className={`recruitment-status status-${recruitment?.status ?? "draft"}`}
          >
            {recruitment?.status.replaceAll("_", " ") ?? "not started"}
          </b>
        </header>

        {!recruitment ? (
          <section className="recruitment-card">
            <h2>Define the job</h2>
            <p>
              Record the candidate’s accountable job before readiness checks can
              run.
            </p>
            <div className="wizard-fields">
              <label>
                Job description
                <textarea
                  value={jobDescription}
                  onChange={(event) => setJobDescription(event.target.value)}
                />
              </label>
              <label>
                Worker profile ID <small>optional</small>
                <input
                  value={workerProfileId}
                  onChange={(event) => setWorkerProfileId(event.target.value)}
                />
              </label>
              <label>
                Template ID <small>optional</small>
                <input
                  value={templateId}
                  onChange={(event) => setTemplateId(event.target.value)}
                />
              </label>
            </div>
            <button
              className="primary-action"
              disabled={busy || !jobDescription.trim()}
              onClick={start}
              type="button"
            >
              Start recruitment
            </button>
          </section>
        ) : (
          <>
            <section className="recruitment-card recruitment-job">
              <div>
                <span>Job definition</span>
                <p>{recruitment.jobDescription}</p>
              </div>
              <div>
                <span>Runtime</span>
                <p>{worker.runtimeProfileId}</p>
              </div>
              <div>
                <span>Workstation</span>
                <p>{worker.workstationProfileId ?? "Not configured"}</p>
              </div>
            </section>
            <section className="readiness-grid" aria-label="Readiness checks">
              {recruitment.checks.map((check) => (
                <article
                  className={`readiness-${check.status}`}
                  key={check.name}
                >
                  <i>{check.status === "passed" ? "✓" : "×"}</i>
                  <div>
                    <h2>{check.name}</h2>
                    <p>{check.message}</p>
                  </div>
                </article>
              ))}
              {recruitment.checks.length === 0 && (
                <p className="detail-empty">
                  Readiness has not been evaluated yet.
                </p>
              )}
            </section>
            <footer className="recruitment-actions">
              {recruitment.status !== "hired" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void perform(() =>
                      workforceApi.evaluateRecruitment(workerId),
                    )
                  }
                  type="button"
                >
                  {busy ? "Checking…" : "Run readiness checks"}
                </button>
              )}
              {recruitment.status === "ready_to_hire" && (
                <button
                  className="primary-action"
                  disabled={busy}
                  onClick={() => void hire()}
                  type="button"
                >
                  Hire and activate
                </button>
              )}
              {recruitment.status === "hired" && (
                <a
                  className="primary-action"
                  href={`/?view=worker&worker=${worker.id}`}
                >
                  Open active worker
                </a>
              )}
            </footer>
          </>
        )}
        {error && (
          <p className="dashboard-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
