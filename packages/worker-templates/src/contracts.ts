export interface TemplateToolDefault {
  readonly toolId: string;
  readonly permissions: readonly string[];
}

export interface WorkerTemplate {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly role: string;
  readonly domainId: string;
  readonly avatarId?: string;
  readonly voiceId?: string;
  readonly runtimeProfileId: string;
  readonly workstationProfileId?: string;
  readonly defaultSkillIds: readonly string[];
  readonly defaultTools: readonly TemplateToolDefault[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface WorkerTemplateVersion extends WorkerTemplate {
  readonly templateId: string;
}

export type CreateWorkerTemplateInput = Omit<
  WorkerTemplate,
  "id" | "version" | "createdAt" | "updatedAt"
>;

export interface UpdateWorkerTemplateInput extends Partial<CreateWorkerTemplateInput> {
  readonly expectedVersion: number;
}
