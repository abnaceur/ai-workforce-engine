import type { CreateWorkerInput } from "@1122/worker-protocol";

export interface WorkerWizardState {
  readonly templateId: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly role: string;
  readonly domainId: string;
  readonly avatarId: string;
  readonly voiceId: string;
  readonly runtimeProfileId: string;
  readonly skillIds: readonly string[];
  readonly toolIds: readonly string[];
  readonly permissions: Readonly<Record<string, readonly string[]>>;
  readonly workstationEnabled: boolean;
  readonly workstationProfileId: string;
}

export interface WizardToolShape {
  readonly id: string;
  readonly permissions: readonly string[];
}

export interface WizardTemplateShape {
  readonly id: string;
  readonly role: string;
  readonly domainId: string;
  readonly avatarId?: string;
  readonly voiceId?: string;
  readonly runtimeProfileId: string;
  readonly workstationProfileId?: string;
  readonly defaultSkillIds: readonly string[];
  readonly defaultTools: readonly {
    readonly toolId: string;
    readonly permissions: readonly string[];
  }[];
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCE = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;

export const EMPTY_WORKER_WIZARD: WorkerWizardState = Object.freeze({
  templateId: "",
  name: "",
  slug: "",
  description: "",
  role: "",
  domainId: "",
  avatarId: "",
  voiceId: "",
  runtimeProfileId: "codex-default",
  skillIds: Object.freeze([]),
  toolIds: Object.freeze([]),
  permissions: Object.freeze({}),
  workstationEnabled: false,
  workstationProfileId: "linux-standard",
});

export function applyWorkerTemplate(
  state: WorkerWizardState,
  template: WizardTemplateShape,
  availableSkillIds: readonly string[],
  availableTools: readonly WizardToolShape[],
): WorkerWizardState {
  const skillIds = template.defaultSkillIds.filter((id) =>
    availableSkillIds.includes(id),
  );
  const defaultTools = template.defaultTools.filter(({ toolId }) =>
    availableTools.some(({ id }) => id === toolId),
  );
  return Object.freeze({
    ...state,
    templateId: template.id,
    role: template.role,
    domainId: template.domainId,
    avatarId: template.avatarId ?? "",
    voiceId: template.voiceId ?? "",
    runtimeProfileId: template.runtimeProfileId,
    skillIds: Object.freeze(skillIds),
    toolIds: Object.freeze(defaultTools.map(({ toolId }) => toolId)),
    permissions: Object.freeze(
      Object.fromEntries(
        defaultTools.map(({ toolId, permissions }) => [
          toolId,
          Object.freeze([...permissions]),
        ]),
      ),
    ),
    workstationEnabled: Boolean(template.workstationProfileId),
    workstationProfileId:
      template.workstationProfileId ?? state.workstationProfileId,
  });
}

export function slugifyWorkerName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 63)
    .replace(/-$/g, "");
}

export function validateWizardStep(
  step: number,
  state: WorkerWizardState,
  tools: readonly WizardToolShape[],
): string | undefined {
  if (step === 0) {
    if (!state.name.trim() || state.name.trim().length > 200)
      return "Enter a worker name up to 200 characters.";
    if (!SLUG.test(state.slug) || state.slug.length > 63)
      return "Use a lowercase URL slug separated by hyphens.";
  }
  if (step === 1 && (!state.role.trim() || state.role.length > 200))
    return "Enter the worker role.";
  if (step === 2 && !state.domainId) return "Select a domain.";
  if (step === 4 && state.voiceId && !REFERENCE.test(state.voiceId))
    return "Voice profile IDs may contain letters, numbers, dots, dashes, and underscores.";
  if (step === 5 && !REFERENCE.test(state.runtimeProfileId))
    return "Enter a valid runtime profile ID.";
  if (step === 8) {
    for (const toolId of state.toolIds) {
      const tool = tools.find(({ id }) => id === toolId);
      const selected = state.permissions[toolId] ?? [];
      if (tool && tool.permissions.length > 0 && selected.length === 0)
        return "Select at least one permission for each assigned tool.";
      if (
        selected.some((permission) => !tool?.permissions.includes(permission))
      )
        return "A selected permission is not declared by its tool.";
    }
  }
  if (
    step === 9 &&
    state.workstationEnabled &&
    !REFERENCE.test(state.workstationProfileId)
  )
    return "Enter a valid workstation profile ID.";
  return undefined;
}

export function buildWorkerInput(state: WorkerWizardState): CreateWorkerInput {
  return Object.freeze({
    slug: state.slug,
    name: state.name.trim(),
    role: state.role.trim(),
    ...(state.description.trim()
      ? { description: state.description.trim() }
      : {}),
    domainId: state.domainId,
    ...(state.avatarId ? { avatarId: state.avatarId } : {}),
    ...(state.voiceId ? { voiceId: state.voiceId } : {}),
    runtimeProfileId: state.runtimeProfileId,
    ...(state.workstationEnabled
      ? { workstationProfileId: state.workstationProfileId }
      : {}),
  });
}
