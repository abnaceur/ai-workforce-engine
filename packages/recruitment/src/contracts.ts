import type { Worker } from "@1122/worker-protocol";

export const RECRUITMENT_STATUSES = [
  "draft",
  "readiness_failed",
  "ready_to_hire",
  "hired",
] as const;
export type RecruitmentStatus = (typeof RECRUITMENT_STATUSES)[number];

export const READINESS_CHECK_NAMES = [
  "identity",
  "domain",
  "avatar",
  "runtime",
  "skills",
  "tools",
  "permissions",
  "workstation",
] as const;
export type ReadinessCheckName = (typeof READINESS_CHECK_NAMES)[number];
export type ReadinessCheckStatus = "passed" | "failed";

export interface ReadinessCheck {
  readonly id?: string;
  readonly name: ReadinessCheckName;
  readonly status: ReadinessCheckStatus;
  readonly message: string;
  readonly checkedAt?: Date;
}

export interface Recruitment {
  readonly id: string;
  readonly workerId: string;
  readonly jobDescription: string;
  readonly templateId?: string;
  readonly workerProfileId?: string;
  readonly status: RecruitmentStatus;
  readonly checks: readonly ReadinessCheck[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly hiredAt?: Date;
}

export interface StartRecruitmentInput {
  readonly jobDescription: string;
  readonly templateId?: string;
  readonly workerProfileId?: string;
  readonly operatorId: string;
}

export interface ReadinessFacts {
  readonly identityValid: boolean;
  readonly domainActive: boolean;
  readonly avatarAvailable: boolean;
  readonly runtimeConfigured: boolean;
  readonly skillCount: number;
  readonly toolCount: number;
  readonly permissionsValid: boolean;
  readonly workstationReady: boolean;
}

export interface HireResult {
  readonly recruitment: Recruitment;
  readonly worker: Worker;
}

export interface WorkerActivator {
  activate(workerId: string): Promise<Worker>;
}
