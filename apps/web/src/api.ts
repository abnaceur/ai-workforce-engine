import type { Domain, Worker } from "@1122/worker-protocol";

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
      | { message?: string }
      | undefined;
    throw new Error(problem?.message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const workforceApi = {
  workers: (): Promise<readonly Worker[]> => request("/workers"),
  domains: (): Promise<readonly Domain[]> => request("/domains"),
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
