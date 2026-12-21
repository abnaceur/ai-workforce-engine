import type {
  CreateWorkerInput,
  Domain,
  Skill,
  Worker,
  WorkerLanguageCode,
  WorkerEnvironmentId,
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
  readonly thumbnail?: string;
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
export interface WorkerRemoteServerView {
  readonly configured: boolean;
  readonly publicKey?: string;
  readonly host?: string;
  readonly username?: string;
  readonly reportPath?: string;
  readonly updatedAt?: string;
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
export interface WorkerUpdateView {
  readonly outcome: "worker_update";
  readonly conversation: { readonly id: string };
  readonly request: Message;
  readonly message: Message;
  readonly snapshot: {
    readonly workerStatus: string;
    readonly activeTasks: number;
    readonly completedTasks: number;
    readonly latestActivityAt?: string;
    readonly remoteUpdates: number;
  };
}
export interface CodexStatusView {
  readonly provider: "codex";
  readonly enabled: boolean;
  readonly model: string;
  readonly reasoningEffort: string;
  readonly timeoutMs: number;
  readonly loggedIn: boolean;
  readonly authMethod: "chatgpt" | "api-key" | "unknown";
  readonly checkedAt: string;
  readonly ready: boolean;
  readonly message: string;
  readonly login: {
    readonly running: boolean;
    readonly output: string;
    readonly exitCode?: number | null;
  };
  readonly models: readonly {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly defaultReasoningEffort: string;
    readonly supportedReasoningEfforts: readonly string[];
  }[];
  readonly runtime: {
    readonly sandboxMode: string;
    readonly approvalPolicy: string;
    readonly networkAccessEnabled: boolean;
    readonly webSearchMode: string;
  };
}
export interface SpeechRecognitionStatusView {
  readonly providerId?: string;
  readonly configured: boolean;
  readonly ready: boolean;
  readonly message: string;
}
export interface SpeechSynthesisStatusView {
  readonly providerId?: string;
  readonly configured: boolean;
  readonly ready: boolean;
  readonly voiceId: string;
  readonly voices: readonly SpeechVoiceView[];
  readonly message: string;
}
export interface SpeechVoiceView {
  readonly id: string;
  readonly description: string;
}
export interface RealtimeVoiceStatusView {
  readonly provider: "livekit";
  readonly configured: boolean;
  readonly ready: boolean;
  readonly agentName: string;
  readonly message: string;
}
export interface RealtimeVoiceSessionView {
  readonly provider: "livekit";
  readonly serverUrl: string;
  readonly roomName: string;
  readonly participantToken: string;
  readonly expiresInSeconds: number;
}
export interface RemoteAgentTaskView {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly acceptsReference: boolean;
}
export interface RemoteTaskDispatchView {
  readonly accepted: boolean;
  readonly duplicate?: boolean;
  readonly task: { readonly id: string; readonly label: string };
  readonly workflowId: string;
  readonly reference?: string;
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
      readonly responseStatus: "requested" | "completed";
      readonly conversation: { readonly id: string };
      readonly message: Message;
      readonly response?: Message;
    };

const origin =
  (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/$/, "") ??
  "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, init);
  } catch (reason) {
    throw new ApiError(
      503,
      "API_UNREACHABLE",
      reason instanceof Error && reason.message
        ? `Cannot reach the workforce API: ${reason.message}`
        : "Cannot reach the workforce API. Check that the API service is running.",
    );
  }
  if (response.status === 204) return undefined as T;

  const body = await response.text();
  let payload: unknown;
  try {
    payload = body ? JSON.parse(body) : undefined;
  } catch {
    const contentType = response.headers.get("content-type") ?? "unknown";
    throw new ApiError(
      response.ok ? 502 : response.status,
      "INVALID_API_RESPONSE",
      contentType.includes("text/html")
        ? "The web app reached an HTML page instead of the workforce API. Check the API origin and restart the web server."
        : `The workforce API returned an invalid response (${response.status}).`,
    );
  }
  if (!response.ok) {
    const problem = payload as { message?: string; code?: string } | undefined;
    throw new ApiError(
      response.status,
      problem?.code,
      problem?.message ?? `Request failed (${response.status})`,
    );
  }
  if (payload === undefined)
    throw new ApiError(
      502,
      "EMPTY_API_RESPONSE",
      "The workforce API returned an empty response.",
    );
  return payload as T;
}

async function audioRequest(path: string, init: RequestInit): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, init);
  } catch {
    throw new ApiError(
      503,
      "API_UNREACHABLE",
      "Cannot reach the worker voice service.",
    );
  }
  if (!response.ok) {
    let problem: { readonly code?: string; readonly message?: string } = {};
    try {
      problem = (await response.json()) as typeof problem;
    } catch {
      // Preserve a stable client error when a proxy returns a non-JSON page.
    }
    throw new ApiError(
      response.status,
      problem.code,
      problem.message ?? `Voice synthesis failed (${response.status}).`,
    );
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("audio/"))
    throw new ApiError(
      502,
      "INVALID_AUDIO_RESPONSE",
      "The worker voice service returned invalid audio.",
    );
  const audio = await response.blob();
  if (audio.size === 0)
    throw new ApiError(
      502,
      "EMPTY_AUDIO_RESPONSE",
      "The worker voice service returned empty audio.",
    );
  return audio;
}

export const workforceApi = {
  codexStatus: (): Promise<CodexStatusView> => request("/settings/codex"),
  startCodexLogin: (): Promise<{ readonly login: CodexStatusView["login"] }> =>
    request("/settings/codex/login", { method: "POST" }),
  logoutCodex: (): Promise<CodexStatusView> =>
    request("/settings/codex/logout", { method: "POST" }),
  selectCodexModel: (model: string): Promise<CodexStatusView> =>
    request("/settings/codex/model", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
    }),
  speechStatus: (): Promise<SpeechRecognitionStatusView> =>
    request("/settings/speech"),
  speechSynthesisStatus: (): Promise<SpeechSynthesisStatusView> =>
    request("/settings/speech/synthesis"),
  realtimeVoiceStatus: (): Promise<RealtimeVoiceStatusView> =>
    request("/settings/voice/realtime"),
  createRealtimeVoiceSession: (
    workerId: string,
    voiceId?: string,
  ): Promise<RealtimeVoiceSessionView> =>
    request(`/workers/${workerId}/voice/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...(voiceId ? { voiceId } : {}) }),
    }),
  synthesizeSpeech: (
    workerId: string,
    text: string,
    voiceId?: string,
  ): Promise<Blob> =>
    audioRequest(`/workers/${workerId}/speech/syntheses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, ...(voiceId ? { voiceId } : {}) }),
    }),
  transcribeSpeech: (
    workerId: string,
    audio: Blob,
    language: string,
  ): Promise<{ readonly text: string; readonly providerId: string }> =>
    request(`/workers/${workerId}/speech/transcriptions`, {
      method: "POST",
      headers: {
        "content-type": audio.type || "audio/webm",
        "x-1122-language": language,
      },
      body: audio,
    }),
  agentTasks: (workerId: string): Promise<readonly RemoteAgentTaskView[]> =>
    request(`/workers/${workerId}/agent/tasks`),
  dispatchAgentTask: (
    workerId: string,
    taskId: string,
  ): Promise<RemoteTaskDispatchView> =>
    request(`/workers/${workerId}/agent/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        taskId,
        idempotencyKey: `operator-web:${taskId}:${new Date().toISOString().slice(0, 16)}`,
      }),
    }),
  workers: (): Promise<readonly Worker[]> => request("/workers"),
  createWorker: (input: CreateWorkerInput): Promise<Worker> =>
    request("/workers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  updateWorker: (
    workerId: string,
    input: {
      readonly avatarId?: string | null;
      readonly languageCode?: WorkerLanguageCode;
      readonly environmentId?: WorkerEnvironmentId;
    },
  ): Promise<Worker> =>
    request(`/workers/${workerId}`, {
      method: "PATCH",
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
  remoteServer: (workerId: string): Promise<WorkerRemoteServerView> =>
    request(`/workers/${workerId}/remote-server`),
  ensureRemoteServerIdentity: (
    workerId: string,
  ): Promise<WorkerRemoteServerView> =>
    request(`/workers/${workerId}/remote-server/ssh-key`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operatorId: "operator-web" }),
    }),
  configureRemoteServer: (
    workerId: string,
    input: {
      readonly host: string;
      readonly username: string;
      readonly reportPath: string;
    },
  ): Promise<WorkerRemoteServerView> =>
    request(`/workers/${workerId}/remote-server`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, operatorId: "operator-web" }),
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
  askForUpdate: (
    workerId: string,
    conversationId?: string,
  ): Promise<WorkerUpdateView> =>
    request(`/workers/${workerId}/updates`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(conversationId ? { conversationId } : {}),
        operatorId: "operator-web",
        operatorName: "Operator",
      }),
    }),
};
