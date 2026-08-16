import { useEffect, useState, type ReactNode } from "react";
import type { Domain, Skill, Worker } from "@1122/worker-protocol";
import {
  workforceApi,
  type CreationTool,
  type WorkerCreationCatalog,
  type WorkerTemplateView,
} from "./api.js";
import {
  applyWorkerTemplate,
  buildWorkerInput,
  EMPTY_WORKER_WIZARD,
  slugifyWorkerName,
  validateWizardStep,
  type WorkerWizardState,
} from "./worker-wizard-model.js";

const STEPS = [
  "Identity",
  "Role",
  "Domain",
  "Avatar",
  "Voice",
  "Runtime",
  "Skills",
  "Tools",
  "Permissions",
  "Workstation",
  "Review",
  "Create",
] as const;

function Choice({
  active,
  children,
  onClick,
}: {
  readonly active: boolean;
  readonly children: ReactNode;
  readonly onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className="wizard-choice"
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function toggle(values: readonly string[], value: string): readonly string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

export function WorkerWizard() {
  const [step, setStep] = useState(0);
  const [state, setState] = useState<WorkerWizardState>(EMPTY_WORKER_WIZARD);
  const [domains, setDomains] = useState<readonly Domain[]>([]);
  const [skills, setSkills] = useState<readonly Skill[]>([]);
  const [catalog, setCatalog] = useState<WorkerCreationCatalog>({
    avatars: [],
    tools: [],
  });
  const [templates, setTemplates] = useState<readonly WorkerTemplateView[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Worker>();
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.all([
      workforceApi.domains(),
      workforceApi.skills(),
      workforceApi.creationCatalog(),
      workforceApi.workerTemplates(),
    ])
      .then(([loadedDomains, loadedSkills, loadedCatalog, loadedTemplates]) => {
        setDomains(loadedDomains);
        setSkills(loadedSkills);
        setCatalog(loadedCatalog);
        setTemplates(loadedTemplates);
      })
      .catch((reason: unknown) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Worker creation catalog unavailable",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  const update = (values: Partial<WorkerWizardState>) =>
    setState((current) => ({ ...current, ...values }));
  const next = () => {
    const problem = validateWizardStep(step, state, catalog.tools);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  };
  const selectTool = (tool: CreationTool) => {
    const selected = !state.toolIds.includes(tool.id);
    update({
      toolIds: toggle(state.toolIds, tool.id),
      permissions: {
        ...state.permissions,
        [tool.id]: selected ? [...tool.permissions] : [],
      },
    });
  };
  const create = async () => {
    setSaving(true);
    setError("");
    try {
      const worker =
        created ?? (await workforceApi.createWorker(buildWorkerInput(state)));
      setCreated(worker);
      await Promise.all(
        state.skillIds.map((skillId) =>
          workforceApi.assignSkill(worker.id, skillId),
        ),
      );
      await Promise.all(
        state.toolIds.map((toolId) =>
          workforceApi.configureTool(
            worker.id,
            toolId,
            state.permissions[toolId] ?? [],
          ),
        ),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Worker could not be created",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return <main className="loading">Loading creation catalog…</main>;
  return (
    <main className="wizard-shell">
      <header className="topbar detail-topbar">
        <a className="brand" href="/">
          11<span>22</span>
        </a>
        <span>AI Workforce</span>
        <nav>
          <a href="/">Workers</a> <b>/</b> Create worker
        </nav>
        <button aria-label="Operator account">OP</button>
      </header>
      <div className="wizard-layout">
        <aside className="wizard-progress" aria-label="Creation steps">
          <span>New AI worker</span>
          <h1>Recruit</h1>
          <ol>
            {STEPS.map((label, index) => (
              <li
                aria-current={index === step ? "step" : undefined}
                className={index < step ? "complete" : ""}
                key={label}
              >
                <i>{index + 1}</i>
                {label}
              </li>
            ))}
          </ol>
        </aside>
        <section className="wizard-panel">
          <header>
            <span>
              Step {step + 1} of {STEPS.length}
            </span>
            <h2>{STEPS[step]}</h2>
          </header>
          {step === 0 && (
            <div className="wizard-fields">
              <label>
                Worker name
                <input
                  autoFocus
                  value={state.name}
                  onChange={(event) =>
                    update({
                      name: event.target.value,
                      slug: slugifyWorkerName(event.target.value),
                    })
                  }
                />
              </label>
              <label>
                URL slug
                <input
                  value={state.slug}
                  onChange={(event) => update({ slug: event.target.value })}
                />
              </label>
              <label>
                Description
                <textarea
                  value={state.description}
                  onChange={(event) =>
                    update({ description: event.target.value })
                  }
                />
              </label>
            </div>
          )}
          {step === 1 && (
            <div className="wizard-fields">
              <div className="wizard-choices" aria-label="Worker templates">
                <Choice
                  active={!state.templateId}
                  onClick={() => update({ templateId: "" })}
                >
                  <strong>Custom worker</strong>
                  <span>Configure every operating default manually.</span>
                </Choice>
                {templates.map((template) => (
                  <Choice
                    active={state.templateId === template.id}
                    key={template.id}
                    onClick={() =>
                      setState((current) =>
                        applyWorkerTemplate(
                          current,
                          template,
                          skills.map(({ id }) => id),
                          catalog.tools,
                        ),
                      )
                    }
                  >
                    <strong>{template.name}</strong>
                    <span>{template.description}</span>
                  </Choice>
                ))}
              </div>
              <label>
                Job role
                <input
                  autoFocus
                  placeholder="Digital Marketing Agent"
                  value={state.role}
                  onChange={(event) => update({ role: event.target.value })}
                />
              </label>
              <p>Describe the worker’s accountable operating role.</p>
            </div>
          )}
          {step === 2 && (
            <div className="wizard-choices">
              {domains.map((domain) => (
                <Choice
                  active={state.domainId === domain.id}
                  key={domain.id}
                  onClick={() => update({ domainId: domain.id })}
                >
                  <strong>{domain.name}</strong>
                  <span>{domain.description}</span>
                </Choice>
              ))}
              {domains.length === 0 && <p>No domains are registered.</p>}
            </div>
          )}
          {step === 3 && (
            <div className="wizard-choices avatar-choices">
              <Choice
                active={!state.avatarId}
                onClick={() => update({ avatarId: "" })}
              >
                <strong>No avatar</strong>
                <span>Worker operates without a visual identity.</span>
              </Choice>
              {catalog.avatars.map((avatar) => (
                <Choice
                  active={state.avatarId === avatar.id}
                  key={avatar.id}
                  onClick={() => update({ avatarId: avatar.id })}
                >
                  {avatar.id === "mounir" && (
                    <img src="/avatars/mounir/thumbnail/mounir.webp" alt="" />
                  )}
                  <strong>{avatar.name}</strong>
                  <span>
                    v{avatar.version} · {avatar.license}
                  </span>
                </Choice>
              ))}
            </div>
          )}
          {step === 4 && (
            <div className="wizard-fields">
              <label>
                Voice profile ID <small>optional</small>
                <input
                  autoFocus
                  placeholder="professional-en"
                  value={state.voiceId}
                  onChange={(event) => update({ voiceId: event.target.value })}
                />
              </label>
            </div>
          )}
          {step === 5 && (
            <div className="wizard-fields">
              <label>
                Runtime profile ID
                <input
                  autoFocus
                  value={state.runtimeProfileId}
                  onChange={(event) =>
                    update({ runtimeProfileId: event.target.value })
                  }
                />
              </label>
              <p>The runtime profile must be configured on the orchestrator.</p>
            </div>
          )}
          {step === 6 && (
            <div className="wizard-choices">
              {skills.map((skill) => (
                <Choice
                  active={state.skillIds.includes(skill.id)}
                  key={skill.id}
                  onClick={() =>
                    update({ skillIds: toggle(state.skillIds, skill.id) })
                  }
                >
                  <strong>{skill.name}</strong>
                  <span>
                    v{skill.version} · {skill.description}
                  </span>
                </Choice>
              ))}
              {skills.length === 0 && <p>No skills are registered.</p>}
            </div>
          )}
          {step === 7 && (
            <div className="wizard-choices">
              {catalog.tools.map((tool) => (
                <Choice
                  active={state.toolIds.includes(tool.id)}
                  key={tool.id}
                  onClick={() => selectTool(tool)}
                >
                  <strong>{tool.name}</strong>
                  <span>{tool.description}</span>
                </Choice>
              ))}
              {catalog.tools.length === 0 && <p>No tools are registered.</p>}
            </div>
          )}
          {step === 8 && (
            <div className="permission-groups">
              {catalog.tools
                .filter(({ id }) => state.toolIds.includes(id))
                .map((tool) => (
                  <fieldset key={tool.id}>
                    <legend>{tool.name}</legend>
                    {tool.permissions.map((permission) => (
                      <label key={permission}>
                        <input
                          checked={(state.permissions[tool.id] ?? []).includes(
                            permission,
                          )}
                          onChange={() =>
                            update({
                              permissions: {
                                ...state.permissions,
                                [tool.id]: toggle(
                                  state.permissions[tool.id] ?? [],
                                  permission,
                                ),
                              },
                            })
                          }
                          type="checkbox"
                        />
                        {permission}
                      </label>
                    ))}
                  </fieldset>
                ))}
              {state.toolIds.length === 0 && (
                <p>No tools selected. The worker remains denied by default.</p>
              )}
            </div>
          )}
          {step === 9 && (
            <div className="wizard-fields">
              <label className="check-label">
                <input
                  checked={state.workstationEnabled}
                  onChange={(event) =>
                    update({ workstationEnabled: event.target.checked })
                  }
                  type="checkbox"
                />
                Configure a dedicated workstation profile
              </label>
              {state.workstationEnabled && (
                <label>
                  Workstation profile ID
                  <input
                    value={state.workstationProfileId}
                    onChange={(event) =>
                      update({ workstationProfileId: event.target.value })
                    }
                  />
                </label>
              )}
            </div>
          )}
          {step === 10 && (
            <dl className="wizard-review">
              {[
                ["Identity", `${state.name} (${state.slug})`],
                ["Role", state.role],
                [
                  "Template",
                  templates.find(({ id }) => id === state.templateId)?.name ??
                    "Custom",
                ],
                [
                  "Domain",
                  domains.find(({ id }) => id === state.domainId)?.name ?? "—",
                ],
                ["Avatar", state.avatarId || "None"],
                ["Voice", state.voiceId || "None"],
                ["Runtime", state.runtimeProfileId],
                ["Skills", String(state.skillIds.length)],
                ["Tools", String(state.toolIds.length)],
                [
                  "Workstation",
                  state.workstationEnabled
                    ? state.workstationProfileId
                    : "Not configured",
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {step === 11 && (
            <div className="wizard-create">
              {created && !error ? (
                <>
                  <span>Worker created</span>
                  <h3>{created.name} is a draft worker.</h3>
                  <p>
                    Skills, tools, and worker-scope permissions have been
                    persisted. Activation remains a separate readiness action.
                  </p>
                  <a
                    className="primary-action"
                    href={`/?view=recruit-worker&worker=${created.id}${
                      state.templateId ? `&template=${state.templateId}` : ""
                    }`}
                  >
                    Continue recruitment
                  </a>
                </>
              ) : (
                <>
                  <span>Ready to create</span>
                  <h3>Create {state.name}</h3>
                  <p>
                    The worker will be created in draft state. No workstation is
                    provisioned and no worker is activated by this action.
                  </p>
                  <button
                    className="primary-action"
                    disabled={saving}
                    onClick={() => void create()}
                    type="button"
                  >
                    {saving ? "Creating…" : "Create worker"}
                  </button>
                </>
              )}
            </div>
          )}
          {error && (
            <p className="dashboard-error" role="alert">
              {error}
            </p>
          )}
          {!created && (
            <footer className="wizard-actions">
              <button
                disabled={step === 0 || saving}
                onClick={() => {
                  setError("");
                  setStep((current) => Math.max(0, current - 1));
                }}
                type="button"
              >
                Back
              </button>
              {step < STEPS.length - 1 && (
                <button disabled={saving} onClick={next} type="button">
                  {step === STEPS.length - 2 ? "Continue to create" : "Next"}
                </button>
              )}
            </footer>
          )}
        </section>
      </div>
    </main>
  );
}
