export const WORKSTATION_CONTRACT_VERSION = 1 as const;
export const WORKSTATION_IMAGE_VERSION = "0.1.0" as const;
export const WORKSTATION_IMAGE =
  `1122/worker-workstation:${WORKSTATION_IMAGE_VERSION}` as const;
export const WORKSTATION_USER = Object.freeze({
  name: "worker",
  uid: 1122,
  gid: 1122,
  home: "/home/worker",
});
export const WORKSTATION_WORKSPACE = "/workspace" as const;

export const WORKSTATION_CAPABILITIES = [
  "filesystem",
  "terminal",
  "git",
  "browser",
  "media-processing",
  "codex-runtime",
] as const;

export type WorkstationCapability = (typeof WORKSTATION_CAPABILITIES)[number];

export interface WorkstationProfileInput {
  readonly id: string;
  readonly image: string;
  readonly capabilities: readonly WorkstationCapability[];
  readonly approvedTools: readonly string[];
}

export interface WorkstationProfile {
  readonly id: string;
  readonly contractVersion: typeof WORKSTATION_CONTRACT_VERSION;
  readonly image: string;
  readonly user: typeof WORKSTATION_USER;
  readonly workspace: typeof WORKSTATION_WORKSPACE;
  readonly persistentVolumeTarget: typeof WORKSTATION_WORKSPACE;
  readonly capabilities: readonly WorkstationCapability[];
  readonly approvedTools: readonly string[];
}

export class WorkstationProfileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkstationProfileValidationError";
  }
}

const IDENTIFIER = /^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/;
const TOOL_IDENTIFIER = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const IMAGE_REFERENCE =
  /^(?:[a-z0-9]+(?:[._-][a-z0-9]+)*(?::[0-9]+)?\/)*(?:[a-z0-9]+(?:[._-][a-z0-9]+)*)(?::[A-Za-z0-9][A-Za-z0-9._-]{0,127}|@sha256:[a-f0-9]{64})$/;

function unique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

export function createWorkstationProfile(
  input: WorkstationProfileInput,
): WorkstationProfile {
  if (!IDENTIFIER.test(input.id) || input.id.length > 100)
    throw new WorkstationProfileValidationError(
      "Workstation profile id is invalid",
    );
  if (
    !IMAGE_REFERENCE.test(input.image) ||
    input.image.endsWith(":latest") ||
    input.image.length > 255
  )
    throw new WorkstationProfileValidationError(
      "Workstation image must use an explicit version tag or sha256 digest",
    );
  if (
    input.capabilities.length === 0 ||
    !unique(input.capabilities) ||
    input.capabilities.some(
      (capability) =>
        !WORKSTATION_CAPABILITIES.includes(capability as WorkstationCapability),
    )
  )
    throw new WorkstationProfileValidationError(
      "Workstation capabilities are invalid",
    );
  if (
    !unique(input.approvedTools) ||
    input.approvedTools.some(
      (tool) => !TOOL_IDENTIFIER.test(tool) || tool.length > 100,
    )
  )
    throw new WorkstationProfileValidationError(
      "Workstation approved tools are invalid",
    );

  return Object.freeze({
    id: input.id,
    contractVersion: WORKSTATION_CONTRACT_VERSION,
    image: input.image,
    user: WORKSTATION_USER,
    workspace: WORKSTATION_WORKSPACE,
    persistentVolumeTarget: WORKSTATION_WORKSPACE,
    capabilities: Object.freeze([...input.capabilities]),
    approvedTools: Object.freeze([...input.approvedTools]),
  });
}

export const DEFAULT_WORKER_WORKSTATION_PROFILE = createWorkstationProfile({
  id: "worker-default-v1",
  image: WORKSTATION_IMAGE,
  capabilities: WORKSTATION_CAPABILITIES,
  approvedTools: [
    "filesystem",
    "terminal",
    "git",
    "browser",
    "ffmpeg",
    "codex",
  ],
});
