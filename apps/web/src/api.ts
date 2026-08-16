import type {
  CreateWorkerInput,
  Domain,
  Skill,
  Worker,
} from "@1122/worker-protocol";

export interface Attachment {
  readonly id: string;
  readonly workspaceFileId: string;
}
export interface Message {
  readonly id: string;
  readonly role: "user" | "assistant" | "system" | "tool";
  readonly content: string;
  readonly author: { readonly displayName: string };
  readonly relatedTaskId?: string;
  readonly attachments: readonly Attachment[];
  readonly createdAt: string;
}
export interface ConversationContext {
  readonly conversation: { readonly id: string };
  readonly messages: readonly Message[];
  readonly hasMore: boolean;
}
export interface ChatTask {
  readonly id: string;
  readonly title: string;
  readonly status: string;
}
export interface DetailTask extends ChatTask {
  readonly workerId: string;
  readonly objective: string;
  readonly priority: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt?: string;
}
export interface SkillView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly allowedTools: readonly string[];
}
export interface AssignedToolView {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: readonly string[];
  readonly assignedPermissions: readonly string[];
  readonly assignedAt: string;
}
export interface MemoryView {
  readonly id: string;
  readonly taskId?: string;
  readonly class: string;
  readonly source: string;
  readonly content: string;
  readonly importance: number;
  readonly tags: readonly string[];
  readonly createdAt: string;
}
export interface WorkstationView {
  readonly id: string;
  readonly profileId: string;
  readonly status: string;
  readonly resourceLimits: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly stoppedAt?: string;
}
export interface WorkspaceFileView {
  readonly id: string;
  readonly taskId?: string;
  readonly path: string;
  readonly creatorType: string;
  readonly creatorId: string;
  readonly source: string;
  readonly mediaType: string;
  readonly sizeBytes: string;
  readonly createdAt: string;
}
export interface WorkstationToolActivityView {
  readonly id: string;
  readonly taskId?: string;
  readonly toolName: string;
  readonly channel: "browser" | "terminal" | "application";
  readonly result: string;
  readonly createdAt: string;
}
export interface WorkstationInspectionView {
  readonly mode: "read_only";
  readonly remoteControlAvailable: false;
  readonly currentApplication: "Browser" | "Terminal" | "Application" | "Idle";
  readonly currentTask?: DetailTask;
  readonly browser: {
    readonly active: boolean;
    readonly lastAction?: string;
    readonly lastActivityAt?: string;
  };
  readonly terminal: {
    readonly active: boolean;
    readonly lastAction?: string;
    readonly lastActivityAt?: string;
  };
  readonly recentFiles: readonly WorkspaceFileView[];
  readonly activity: readonly WorkstationToolActivityView[];
}
export interface MeetingView {
  readonly id: string;
  readonly provider: string;
  readonly externalMeetingId: string;
  readonly objective?: string;
  readonly status: string;
  readonly scheduledAt?: string;
  readonly joinedAt?: string;
  readonly leftAt?: string;
  readonly createdAt: string;
}
export interface ActivityView {
  readonly id: string;
  readonly sequence: string;
  readonly taskId?: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly occurredAt: string;
}
export interface WorkerDetailView {
  readonly worker: Worker;
  readonly domain: Domain;
  readonly tasks: readonly DetailTask[];
  readonly skills: readonly SkillView[];
  readonly tools: readonly AssignedToolView[];
  readonly memory: readonly MemoryView[];
  readonly workstations: readonly WorkstationView[];
  readonly workstationInspection: WorkstationInspectionView;
  readonly meetings: readonly MeetingView[];
  readonly activity: readonly ActivityView[];
}
export interface CreationAvatar {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly capabilities: Readonly<Record<string, unknown>>;
}
export interface CreationTool {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly permissions: readonly string[];
}
export interface WorkerCreationCatalog {
  readonly avatars: readonly CreationAvatar[];
  readonly tools: readonly CreationTool[];
}
export interface WorkerTemplateView {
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
  readonly defaultTools: readonly {
    readonly toolId: string;
    readonly permissions: readonly string[];
  }[];
  readonly version: number;
}
export interface ReadinessCheckView {
  readonly id?: string;
  readonly name: string;
  readonly status: "passed" | "failed";
  readonly message: string;
  readonly checkedAt?: string;
}
export interface RecruitmentView {
  readonly id: string;
  readonly workerId: string;
  readonly jobDescription: string;
  readonly templateId?: string;
  readonly workerProfileId?: string;
  readonly status: "draft" | "readiness_failed" | "ready_to_hire" | "hired";
  readonly checks: readonly ReadinessCheckView[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly hiredAt?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export type ChatResult =
  | {
      readonly outcome: "task";
      readonly conversation: { readonly id: string };
      readonly message: Message;
      readonly task: ChatTask;
    }
  | {
      readonly outcome: "conversation_response";
      readonly responseStatus: "requested";
      readonly conversation: { readonly id: string };
      readonly message: Message;
    };

const origin =
  (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/$/, "") ??
  "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${origin}${path}`, init);
  if (!response.ok) {
    const problem = (await response.json().catch(() => undefined)) as
      | { message?: string; code?: string }
      | undefined;
    throw new ApiError(
      response.status,
      problem?.code,
      problem?.message ?? `Request failed (${response.status})`,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const workforceApi = {
  workers: (): Promise<readonly Worker[]> => request("/workers"),
  createWorker: (input: CreateWorkerInput): Promise<Worker> =>
    request("/workers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  domains: (): Promise<readonly Domain[]> => request("/domains"),
  skills: (): Promise<readonly Skill[]> => request("/skills"),
  creationCatalog: (): Promise<WorkerCreationCatalog> =>
    request("/worker-creation/catalog"),
  workerTemplates: (): Promise<readonly WorkerTemplateView[]> =>
    request("/worker-templates"),
  assignSkill: (workerId: string, skillId: string): Promise<void> =>
    request(`/workers/${workerId}/skills/${skillId}`, { method: "POST" }),
  configureTool: (
    workerId: string,
    toolId: string,
    permissions: readonly string[],
  ): Promise<CreationTool> =>
    request(`/workers/${workerId}/tools/${toolId}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ permissions, operatorId: "operator-web" }),
    }),
  recruitment: (workerId: string): Promise<RecruitmentView> =>
    request(`/workers/${workerId}/recruitment`),
  startRecruitment: (
    workerId: string,
    input: {
      readonly jobDescription: string;
      readonly templateId?: string;
      readonly workerProfileId?: string;
    },
  ): Promise<RecruitmentView> =>
    request(`/workers/${workerId}/recruitment`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, operatorId: "operator-web" }),
    }),
  evaluateRecruitment: (workerId: string): Promise<RecruitmentView> =>
    request(`/workers/${workerId}/recruitment/readiness`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operatorId: "operator-web" }),
    }),
  hireRecruitment: (
    workerId: string,
  ): Promise<{
    readonly recruitment: RecruitmentView;
    readonly worker: Worker;
  }> =>
    request(`/workers/${workerId}/recruitment/hire`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operatorId: "operator-web" }),
    }),
  detail: (workerId: string): Promise<WorkerDetailView> =>
    request(`/workers/${workerId}/detail`),
  tasks: (workerId: string): Promise<readonly ChatTask[]> =>
    request(`/workers/${workerId}/tasks`),
  context: (
    workerId: string,
    conversationId: string,
  ): Promise<ConversationContext> =>
    request(`/workers/${workerId}/conversations/${conversationId}`),
  send: (
    workerId: string,
    input: {
      conversationId?: string;
      content: string;
      attachmentIds: readonly string[];
    },
  ): Promise<ChatResult> =>
    request(`/workers/${workerId}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...input,
        operatorId: "operator-web",
        operatorName: "Operator",
      }),
    }),
};
