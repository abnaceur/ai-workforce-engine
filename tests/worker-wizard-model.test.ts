import { describe, expect, it } from "vitest";
import {
  applyWorkerTemplate,
  buildWorkerInput,
  EMPTY_WORKER_WIZARD,
  slugifyWorkerName,
  validateWizardStep,
  type WorkerWizardState,
} from "../apps/web/src/worker-wizard-model.js";

function state(overrides: Partial<WorkerWizardState> = {}): WorkerWizardState {
  return {
    ...EMPTY_WORKER_WIZARD,
    name: "Mounir",
    slug: "mounir",
    role: "Digital Marketing Agent",
    domainId: "domain-id",
    ...overrides,
  };
}

describe("worker creation wizard model", () => {
  it("creates a stable URL slug from a human name", () => {
    expect(slugifyWorkerName("  Research & Insights Agent!  ")).toBe(
      "research-insights-agent",
    );
  });

  it("validates required identity, domain, runtime, and workstation inputs", () => {
    expect(validateWizardStep(0, state({ name: "" }), [])).toMatch(/name/);
    expect(validateWizardStep(2, state({ domainId: "" }), [])).toMatch(
      /domain/,
    );
    expect(
      validateWizardStep(5, state({ runtimeProfileId: "Not valid" }), []),
    ).toMatch(/runtime/);
    expect(
      validateWizardStep(
        9,
        state({ workstationEnabled: true, workstationProfileId: "../host" }),
        [],
      ),
    ).toMatch(/workstation/);
  });

  it("rejects undeclared or empty permissions for a selected tool", () => {
    const tools = [{ id: "browser-id", permissions: ["browser.navigate"] }];
    expect(
      validateWizardStep(8, state({ toolIds: ["browser-id"] }), tools),
    ).toMatch(/at least one/);
    expect(
      validateWizardStep(
        8,
        state({
          toolIds: ["browser-id"],
          permissions: { "browser-id": ["shell.execute"] },
        }),
        tools,
      ),
    ).toMatch(/not declared/);
  });

  it("builds only configured optional worker references", () => {
    expect(
      buildWorkerInput(
        state({
          description: "  Reference worker  ",
          avatarId: "mounir",
          voiceId: "professional-en",
          workstationEnabled: true,
          workstationProfileId: "linux-media",
        }),
      ),
    ).toEqual({
      slug: "mounir",
      name: "Mounir",
      role: "Digital Marketing Agent",
      description: "Reference worker",
      domainId: "domain-id",
      avatarId: "mounir",
      voiceId: "professional-en",
      runtimeProfileId: "codex-default",
      workstationProfileId: "linux-media",
    });
    expect(buildWorkerInput(state())).not.toHaveProperty(
      "workstationProfileId",
    );
  });

  it("applies only available template defaults and keeps them editable", () => {
    const configured = applyWorkerTemplate(
      state({ role: "Original role" }),
      {
        id: "template-id",
        role: "Research Agent",
        domainId: "research-domain",
        avatarId: "mounir",
        voiceId: "professional-en",
        runtimeProfileId: "codex-default",
        workstationProfileId: "linux-research",
        defaultSkillIds: ["available-skill", "removed-skill"],
        defaultTools: [
          {
            toolId: "browser-id",
            permissions: ["browser.navigate"],
          },
          { toolId: "removed-tool", permissions: ["shell.execute"] },
        ],
      },
      ["available-skill"],
      [{ id: "browser-id", permissions: ["browser.navigate"] }],
    );
    expect(configured).toMatchObject({
      templateId: "template-id",
      role: "Research Agent",
      domainId: "research-domain",
      avatarId: "mounir",
      voiceId: "professional-en",
      skillIds: ["available-skill"],
      toolIds: ["browser-id"],
      permissions: { "browser-id": ["browser.navigate"] },
      workstationEnabled: true,
      workstationProfileId: "linux-research",
    });
    expect({ ...configured, role: "Customized Agent" }.role).toBe(
      "Customized Agent",
    );
  });
});
