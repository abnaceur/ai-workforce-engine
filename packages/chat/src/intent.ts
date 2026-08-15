export type ChatIntent = "conversation_response" | "task";

export interface ChatIntentRouter {
  classify(content: string): ChatIntent;
}

const ACTION =
  /^(?:(?:please|kindly|can you|could you|would you|i need you to|i want you to)\s+)*(?:analy[sz]e|build|compile|create|design|draft|edit|find|fix|generate|implement|investigate|organize|plan|prepare|process|produce|publish|research|review|schedule|send|summarize|update|write)\b/i;
const EXPLICIT_TASK = /\b(?:create|open|start|make)\s+(?:a\s+)?task\b/i;

/** A conservative router: ambiguity stays conversational and can be clarified. */
export class RuleBasedChatIntentRouter implements ChatIntentRouter {
  classify(content: string): ChatIntent {
    const normalized = content.trim().replace(/\s+/g, " ");
    return ACTION.test(normalized) || EXPLICIT_TASK.test(normalized)
      ? "task"
      : "conversation_response";
  }
}
