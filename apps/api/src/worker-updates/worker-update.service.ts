import type { WorkerChatService } from "@1122/chat";
import type {
  Conversation,
  ConversationMessage,
  ConversationService,
} from "@1122/conversations";
import type {
  WorkerDetailView,
  WorkerDetailService,
} from "../worker-detail/worker-detail.service.js";
import type { AgentIntegrationsService } from "../agent-integrations/agent-integrations.service.js";
import type { CodexConversationResponder } from "../codex/codex-chat.js";

export interface AskWorkerUpdateInput {
  readonly conversationId?: string;
  readonly operatorId: string;
  readonly operatorName: string;
}

export interface WorkerUpdateResult {
  readonly outcome: "worker_update";
  readonly conversation: Conversation;
  readonly request: ConversationMessage;
  readonly message: ConversationMessage;
  readonly snapshot: {
    readonly workerStatus: string;
    readonly activeTasks: number;
    readonly completedTasks: number;
    readonly latestActivityAt?: Date;
    readonly remoteUpdates: number;
  };
}

const ACTIVE_TASK_STATUSES = new Set(["queued", "running", "waiting"]);

export function summarizeWorkerUpdate(detail: WorkerDetailView): {
  readonly text: string;
  readonly snapshot: Omit<WorkerUpdateResult["snapshot"], "remoteUpdates">;
} {
  const active = detail.tasks.filter(({ status }) =>
    ACTIVE_TASK_STATUSES.has(status),
  );
  const completed = detail.tasks.filter(({ status }) => status === "completed");
  const current =
    active.find(({ status }) => status === "running") ?? active.at(0);
  const latestWorkActivity = detail.activity.find(
    ({ type }) => !type.startsWith("conversation."),
  );
  const latestActivityAt = latestWorkActivity?.occurredAt;
  const status = detail.worker.status.replaceAll("_", " ");
  const work = current
    ? `My current priority is ${current.title}. It is ${current.status}.`
    : "I have no active task at the moment and I am ready for the next assignment.";
  const totals = `${active.length} active task${active.length === 1 ? "" : "s"} and ${completed.length} completed task${completed.length === 1 ? "" : "s"} are recorded.`;
  const activity = latestActivityAt
    ? `My latest recorded activity was ${latestWorkActivity?.type ?? "an update"}.`
    : "There is no recent activity recorded yet.";
  return Object.freeze({
    text: `Hello, this is ${detail.worker.name}. I am currently ${status}. ${work} ${totals} ${activity}`,
    snapshot: Object.freeze({
      workerStatus: detail.worker.status,
      activeTasks: active.length,
      completedTasks: completed.length,
      ...(latestActivityAt ? { latestActivityAt } : {}),
    }),
  });
}

export class WorkerUpdateService {
  constructor(
    private readonly chat: WorkerChatService,
    private readonly conversations: ConversationService,
    private readonly details: WorkerDetailService,
    private readonly responder: CodexConversationResponder,
    private readonly integrations: AgentIntegrationsService,
  ) {}

  async ask(
    workerId: string,
    input: AskWorkerUpdateInput,
  ): Promise<WorkerUpdateResult> {
    const requested = await this.chat.send(workerId, {
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      operatorId: input.operatorId,
      operatorName: input.operatorName,
      content: "Give me a concise update on your current work and status.",
      attachmentIds: [],
    });
    if (requested.outcome !== "conversation_response")
      throw new Error(
        "Worker update request was unexpectedly routed as a task",
      );
    const [detail, remoteUpdates] = await Promise.all([
      this.details.get(workerId),
      this.integrations.updatesWhenConfigured(workerId),
    ]);
    const update = summarizeWorkerUpdate(detail);
    const message = this.responder.enabled
      ? (
          await this.responder.answer(workerId, requested, {
            requestKind: "latest_status_update",
            workforceSnapshot: {
              workerStatus: update.snapshot.workerStatus,
              activeTasks: update.snapshot.activeTasks,
              completedTasks: update.snapshot.completedTasks,
              ...(update.snapshot.latestActivityAt
                ? {
                    latestActivityAt:
                      update.snapshot.latestActivityAt.toISOString(),
                  }
                : {}),
            },
            remoteAgentUpdates: remoteUpdates.map((item) => ({
              id: item.id,
              type: item.type,
              status: item.status,
              summary: item.summary,
              occurredAt: item.occurredAt,
              ...(item.reference ? { reference: item.reference } : {}),
            })),
          })
        ).response
      : await this.conversations.addMessage(
          workerId,
          requested.conversation.id,
          {
            authorType: "worker",
            authorId: workerId,
            role: "assistant",
            content: update.text,
          },
        );
    return Object.freeze({
      outcome: "worker_update",
      conversation: requested.conversation,
      request: requested.message,
      message,
      snapshot: Object.freeze({
        ...update.snapshot,
        remoteUpdates: remoteUpdates.length,
      }),
    });
  }
}
