import { randomUUID } from "node:crypto";

import {
  APIStatusError,
  DEFAULT_API_CONNECT_OPTIONS,
  llm,
  type APIConnectOptions,
} from "@livekit/agents";

interface WorkforceMessage {
  readonly id: string;
  readonly role: string;
  readonly content: string;
  readonly createdAt: string;
}

type WorkforceChatResult =
  | {
      readonly outcome: "task";
      readonly conversation: { readonly id: string };
      readonly task: { readonly title: string; readonly status: string };
    }
  | {
      readonly outcome: "conversation_response";
      readonly conversation: { readonly id: string };
      readonly message: WorkforceMessage;
      readonly response?: WorkforceMessage;
    };

interface WorkforceContext {
  readonly messages: readonly WorkforceMessage[];
}

export interface WorkforceApiLLMOptions {
  readonly apiOrigin: string;
  readonly workerId: string;
  readonly operatorId: string;
  readonly operatorName: string;
  readonly requestFetch?: typeof fetch;
}

export class WorkforceApiLLM extends llm.LLM {
  private conversationId: string | undefined;
  private readonly requestFetch: typeof fetch;

  constructor(private readonly options: WorkforceApiLLMOptions) {
    super();
    this.requestFetch = options.requestFetch ?? globalThis.fetch;
  }

  label(): string {
    return "1122.WorkforceApiLLM";
  }

  override get model(): string {
    return "worker-runtime";
  }

  override get provider(): string {
    return "1122";
  }

  chat({
    chatCtx,
    connOptions = DEFAULT_API_CONNECT_OPTIONS,
  }: {
    chatCtx: llm.ChatContext;
    toolCtx?: llm.ToolContext;
    connOptions?: APIConnectOptions;
    parallelToolCalls?: boolean;
    toolChoice?: llm.ToolChoice;
    extraKwargs?: Record<string, unknown>;
  }): llm.LLMStream {
    return new WorkforceApiLLMStream(this, chatCtx, connOptions);
  }

  async answer(chatCtx: llm.ChatContext, signal: AbortSignal): Promise<string> {
    const userMessage = [...chatCtx.items]
      .reverse()
      .find(
        (item): item is llm.ChatMessage =>
          item.type === "message" && item.role === "user",
      );
    const content = userMessage?.textContent?.trim();
    if (!content) throw new Error("The realtime voice turn has no user text");
    const response = await this.requestFetch(
      `${this.options.apiOrigin}/workers/${encodeURIComponent(this.options.workerId)}/chat`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(this.conversationId
            ? { conversationId: this.conversationId }
            : {}),
          operatorId: this.options.operatorId,
          operatorName: this.options.operatorName,
          content,
          attachmentIds: [],
        }),
        signal,
      },
    );
    if (!response.ok) throw await workforceError(response);
    const result = (await response.json()) as WorkforceChatResult;
    this.conversationId = result.conversation.id;
    if (result.outcome === "task")
      return `I've created the task “${result.task.title}”. It is ${result.task.status}.`;
    if (result.response?.content.trim()) return result.response.content.trim();
    return this.waitForResponse(result.message.createdAt, signal);
  }

  private async waitForResponse(
    requestedAt: string,
    signal: AbortSignal,
  ): Promise<string> {
    if (!this.conversationId)
      throw new Error("The workforce conversation was not created");
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await abortableDelay(500, signal);
      const response = await this.requestFetch(
        `${this.options.apiOrigin}/workers/${encodeURIComponent(this.options.workerId)}/conversations/${encodeURIComponent(this.conversationId)}`,
        { signal },
      );
      if (!response.ok) throw await workforceError(response);
      const context = (await response.json()) as WorkforceContext;
      const answer = [...context.messages]
        .reverse()
        .find(
          (message) =>
            message.role === "assistant" &&
            new Date(message.createdAt).getTime() >=
              new Date(requestedAt).getTime(),
        );
      if (answer?.content.trim()) return answer.content.trim();
    }
    throw new Error("The worker did not finish the voice response in time");
  }
}

class WorkforceApiLLMStream extends llm.LLMStream {
  constructor(
    private readonly workforce: WorkforceApiLLM,
    chatCtx: llm.ChatContext,
    connOptions: APIConnectOptions,
  ) {
    super(workforce, { chatCtx, connOptions });
  }

  protected async run(): Promise<void> {
    const content = await this.workforce.answer(
      this.chatCtx,
      this.abortController.signal,
    );
    if (this.abortController.signal.aborted) return;
    this.queue.put({
      id: randomUUID(),
      delta: { role: "assistant", content },
    });
  }
}

async function workforceError(response: Response): Promise<Error> {
  let message = `Workforce API request failed (${response.status})`;
  let body: object | null = null;
  try {
    const payload = (await response.json()) as unknown;
    if (payload && typeof payload === "object" && !Array.isArray(payload))
      body = payload;
    const detail = payload as { readonly message?: unknown };
    if (typeof detail.message === "string" && detail.message.trim())
      message = detail.message.trim();
  } catch {
    // Keep the bounded status-only error when the response is not JSON.
  }
  return new APIStatusError({
    message,
    options: {
      statusCode: response.status,
      requestId: response.headers.get("x-request-id"),
      body,
    },
  });
}

function abortableDelay(
  milliseconds: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
