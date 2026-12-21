export const WORKER_STATUSES = [
  "draft",
  "provisioning",
  "ready",
  "idle",
  "working",
  "waiting",
  "meeting",
  "paused",
  "error",
  "offline",
] as const;

export type WorkerStatus = (typeof WORKER_STATUSES)[number];

export const WORKER_LANGUAGE_CODES = ["en", "ar", "ar-AE"] as const;
export type WorkerLanguageCode = (typeof WORKER_LANGUAGE_CODES)[number];

export const WORKER_ENVIRONMENT_IDS = ["studio", "workspace-1122"] as const;
export type WorkerEnvironmentId = (typeof WORKER_ENVIRONMENT_IDS)[number];

export interface Worker {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: string;
  readonly description?: string;
  readonly domainId: string;
  readonly avatarId?: string;
  readonly voiceId?: string;
  readonly languageCode?: WorkerLanguageCode;
  readonly environmentId?: WorkerEnvironmentId;
  readonly runtimeProfileId: string;
  readonly workstationProfileId?: string;
  readonly status: WorkerStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateWorkerInput {
  readonly slug: string;
  readonly name: string;
  readonly role: string;
  readonly description?: string;
  readonly domainId: string;
  readonly avatarId?: string;
  readonly voiceId?: string;
  readonly languageCode?: WorkerLanguageCode;
  readonly environmentId?: WorkerEnvironmentId;
  readonly runtimeProfileId: string;
  readonly workstationProfileId?: string;
}

export interface UpdateWorkerInput {
  readonly slug?: string;
  readonly name?: string;
  readonly role?: string;
  readonly description?: string | null;
  readonly domainId?: string;
  readonly avatarId?: string | null;
  readonly voiceId?: string | null;
  readonly languageCode?: WorkerLanguageCode;
  readonly environmentId?: WorkerEnvironmentId;
  readonly runtimeProfileId?: string;
  readonly workstationProfileId?: string | null;
}
