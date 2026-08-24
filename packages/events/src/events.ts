export interface EventDataMap {
  "worker.created": {
    readonly workerId: string;
    readonly status: "draft";
  };
  "worker.drafted": WorkerTransitionData;
  "worker.provisioning": WorkerTransitionData;
  "worker.ready": WorkerTransitionData;
  "worker.idle": WorkerTransitionData;
  "worker.started": WorkerTransitionData;
  "worker.waiting": WorkerTransitionData;
  "worker.listening": WorkerTransitionData;
  "worker.meeting": WorkerTransitionData;
  "worker.paused": WorkerTransitionData;
  "worker.error": WorkerTransitionData;
  "worker.offline": WorkerTransitionData;
  "task.created": TaskIdentityData;
  "task.claimed": TaskIdentityData & {
    readonly runId: string;
    readonly attempt: number;
  };
  "task.started": TaskIdentityData & { readonly runId: string };
  "task.waiting": TaskIdentityData & {
    readonly runId: string;
    readonly reason: string;
  };
  "task.resumed": TaskIdentityData & { readonly runId: string };
  "task.plan.created": TaskIdentityData & {
    readonly runId: string;
    readonly planId: string;
    readonly stepCount: number;
  };
  "task.progress": TaskIdentityData & {
    readonly progress: number;
    readonly message?: string;
    readonly runId?: string;
    readonly planId?: string;
    readonly stepId?: string;
    readonly stepStatus?: string;
  };
  "task.completed": TaskIdentityData & { readonly runId: string };
  "task.failed": TaskIdentityData & {
    readonly runId: string;
    readonly errorCode: string;
  };
  "task.cancelled": TaskIdentityData & { readonly runId?: string };
  "task.retried": TaskIdentityData & { readonly previousAttempt: number };
  "approval.required": ApprovalIdentityData & {
    readonly action: string;
    readonly expiresAt: string;
  };
  "approval.approved": ApprovalIdentityData & { readonly operatorId: string };
  "approval.rejected": ApprovalIdentityData & { readonly operatorId: string };
  "approval.expired": ApprovalIdentityData;
  "memory.created": MemoryIdentityData;
  "memory.deleted": MemoryIdentityData;
  "conversation.created": ConversationIdentityData;
  "conversation.message.created": ConversationIdentityData & {
    readonly messageId: string;
    readonly role: string;
  };
  "conversation.response.requested": ConversationIdentityData & {
    readonly messageId: string;
  };
  "knowledge.ingested": KnowledgeIdentityData;
  "knowledge.deleted": KnowledgeIdentityData;
  "workstation.ready": WorkstationIdentityData;
  "workstation.stopped": WorkstationIdentityData;
  "agent.thinking": AgentIdentityData;
  "agent.tool.started": AgentIdentityData & {
    readonly toolName: string;
    readonly toolCallId: string;
  };
  "agent.tool.completed": AgentIdentityData & {
    readonly toolName: string;
    readonly toolCallId: string;
    readonly success: boolean;
  };
  "tool.presentation": AgentIdentityData & {
    readonly presentationId: string;
  };
  "speech.started": SpeechIdentityData;
  "speech.completed": SpeechIdentityData;
  "speech.cancelled": SpeechIdentityData;
  "speech.failed": SpeechIdentityData & { readonly errorCode: string };
  "transcription.started": TranscriptionIdentityData;
  "transcription.completed": TranscriptionIdentityData;
  "transcription.cancelled": TranscriptionIdentityData;
  "transcription.failed": TranscriptionIdentityData & {
    readonly errorCode: string;
  };
  "voice.turn.listening": VoiceTurnIdentityData;
  "voice.turn.thinking": VoiceTurnIdentityData;
  "voice.turn.speaking": VoiceTurnIdentityData;
  "voice.turn.completed": VoiceTurnIdentityData;
  "voice.turn.interrupted": VoiceTurnIdentityData;
  "voice.turn.failed": VoiceTurnIdentityData & { readonly errorCode: string };
  "meeting.joined": MeetingIdentityData;
  "meeting.left": MeetingIdentityData;
  "meeting.audio.receiving": MeetingIdentityData;
  "meeting.audio.utterance": MeetingIdentityData & {
    readonly participantId: string;
    readonly durationMs: number;
  };
  "meeting.audio.sending": MeetingIdentityData & {
    readonly participantId: string;
    readonly turnId: string;
  };
  "meeting.audio.sent": MeetingIdentityData & {
    readonly participantId: string;
    readonly turnId: string;
  };
  "meeting.audio.dropped": MeetingIdentityData & {
    readonly participantId: string;
    readonly reason: string;
  };
  "meeting.audio.interrupted": MeetingIdentityData & {
    readonly participantId: string;
    readonly turnId: string;
  };
  "meeting.turn.state": MeetingIdentityData & {
    readonly from: string;
    readonly to: string;
    readonly responseId?: string;
    readonly participantId?: string;
  };
  "meeting.turn.queued": MeetingIdentityData & {
    readonly responseId: string;
    readonly participantId: string;
    readonly position: number;
  };
  "meeting.turn.interruption.requested": MeetingIdentityData & {
    readonly participantId: string;
    readonly responseId: string;
  };
  "meeting.avatar.video.started": MeetingAvatarVideoData;
  "meeting.avatar.video.adapted": MeetingAvatarVideoData & {
    readonly previousWidth: number;
    readonly previousHeight: number;
    readonly previousFramesPerSecond: number;
  };
  "meeting.avatar.video.stopped": MeetingAvatarVideoData;
  "meeting.screen.shared": MeetingScreenShareData;
  "meeting.screen.stopped": MeetingScreenShareData;
}

export interface WorkerTransitionData {
  readonly workerId: string;
  readonly from: string;
  readonly to: string;
}

interface TaskIdentityData {
  readonly taskId: string;
  readonly workerId: string;
}

interface WorkstationIdentityData {
  readonly workstationId: string;
  readonly workerId: string;
}

interface ApprovalIdentityData extends TaskIdentityData {
  readonly approvalId: string;
  readonly runId: string;
}

interface MemoryIdentityData {
  readonly memoryId: string;
  readonly workerId: string;
  readonly taskId?: string;
  readonly class: string;
}

interface ConversationIdentityData {
  readonly conversationId: string;
  readonly workerId: string;
  readonly taskId?: string;
}

interface KnowledgeIdentityData {
  readonly knowledgeId: string;
  readonly workerId: string;
  readonly slug: string;
  readonly version: number;
}

interface AgentIdentityData {
  readonly workerId: string;
  readonly taskId: string;
  readonly runId: string;
}

interface SpeechIdentityData {
  readonly workerId: string;
  readonly speechId: string;
}

interface TranscriptionIdentityData {
  readonly workerId: string;
  readonly transcriptionId: string;
  readonly sourceKind: string;
}

interface VoiceTurnIdentityData {
  readonly workerId: string;
  readonly conversationId: string;
  readonly turnId: string;
}

interface MeetingIdentityData {
  readonly workerId: string;
  readonly meetingId: string;
  readonly providerId?: string;
}

interface MeetingAvatarVideoData extends MeetingIdentityData {
  readonly avatarId: string;
  readonly width: number;
  readonly height: number;
  readonly framesPerSecond: number;
}

interface MeetingScreenShareData extends MeetingIdentityData {
  readonly sourceKind:
    | "workstation"
    | "browser"
    | "presentation"
    | "application";
  readonly sourceId: string;
}

export type EventType = keyof EventDataMap;
export type WorkerLifecycleEventType = Exclude<
  Extract<EventType, `worker.${string}`>,
  "worker.created"
>;
export type TaskLifecycleEventType = Extract<EventType, `task.${string}`>;

export interface DomainEvent<Type extends EventType> {
  readonly id: string;
  readonly sequence?: string;
  readonly type: Type;
  readonly schemaVersion: 1;
  readonly occurredAt: Date;
  readonly subject: Readonly<{
    kind:
      | "worker"
      | "task"
      | "approval"
      | "memory"
      | "conversation"
      | "knowledge"
      | "workstation"
      | "meeting"
      | "speech"
      | "transcription"
      | "voice-turn";
    id: string;
  }>;
  readonly correlation?: Readonly<{
    requestId?: string;
    workerId?: string;
    taskId?: string;
    runId?: string;
    approvalId?: string;
    meetingId?: string;
  }>;
  readonly data: Readonly<EventDataMap[Type]>;
}

export type AnyDomainEvent = {
  [Type in EventType]: DomainEvent<Type>;
}[EventType];
export type AnyTaskEvent = {
  [Type in TaskLifecycleEventType]: DomainEvent<Type>;
}[TaskLifecycleEventType];

export interface CreateDomainEventInput<Type extends EventType> {
  readonly id?: string;
  readonly sequence?: string;
  readonly type: Type;
  readonly occurredAt?: Date;
  readonly subject: DomainEvent<Type>["subject"];
  readonly correlation?: DomainEvent<Type>["correlation"];
  readonly data: EventDataMap[Type];
}

export function createDomainEvent<Type extends EventType>(
  input: CreateDomainEventInput<Type>,
): DomainEvent<Type> {
  const event: DomainEvent<Type> = {
    id: input.id ?? globalThis.crypto.randomUUID(),
    ...(input.sequence === undefined ? {} : { sequence: input.sequence }),
    type: input.type,
    schemaVersion: 1,
    occurredAt: input.occurredAt ?? new Date(),
    subject: Object.freeze({ ...input.subject }),
    ...(input.correlation === undefined
      ? {}
      : { correlation: Object.freeze({ ...input.correlation }) }),
    data: Object.freeze({ ...input.data }) as Readonly<EventDataMap[Type]>,
  };
  return Object.freeze(event);
}
