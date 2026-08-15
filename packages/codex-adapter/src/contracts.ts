import type {
  Input,
  ThreadEvent,
  ThreadOptions,
  TurnOptions,
} from "@openai/codex-sdk";

export interface CodexThreadTransport {
  readonly id: string | null;
  runStreamed(
    input: Input,
    options?: TurnOptions,
  ): Promise<{ readonly events: AsyncIterable<ThreadEvent> }>;
}

export interface CodexClientTransport {
  startThread(options: ThreadOptions): CodexThreadTransport;
  resumeThread(id: string, options: ThreadOptions): CodexThreadTransport;
}

export type CodexRuntimeEvent = ThreadEvent;
