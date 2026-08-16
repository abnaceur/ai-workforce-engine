import type { AgentRuntime, JsonValue } from "@1122/agent-runtime";
import type {
  VoiceAgentContextPort,
  VoiceReasoningPort,
  VoiceReasoningRequest,
  VoiceReasoningResult,
} from "./contracts.js";
import { VoiceConversationError } from "./errors.js";

function isJsonObject(
  value: JsonValue | undefined,
): value is { readonly [key: string]: JsonValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function responseText(output: JsonValue | undefined): string {
  const value =
    typeof output === "string"
      ? output
      : isJsonObject(output)
        ? output.response
        : undefined;
  if (typeof value !== "string")
    throw new VoiceConversationError(
      "VOICE_REASONING_RESPONSE",
      "Agent runtime did not return a voice response",
    );
  const normalized = value.trim();
  if (!normalized || normalized.length > 100_000)
    throw new VoiceConversationError(
      "VOICE_REASONING_RESPONSE",
      "Agent runtime returned an invalid voice response",
    );
  return normalized;
}

export class AgentRuntimeVoiceReasoner implements VoiceReasoningPort {
  constructor(
    private readonly runtime: AgentRuntime,
    private readonly contexts: VoiceAgentContextPort,
  ) {}

  async respond(request: VoiceReasoningRequest): Promise<VoiceReasoningResult> {
    if (request.signal.aborted)
      throw new VoiceConversationError(
        "VOICE_INTERRUPTED",
        "Voice turn was interrupted",
      );
    const built = await this.contexts.build(request);
    const run = await this.runtime.startTask({
      task: {
        taskId: request.turnId,
        workerId: request.workerId,
        title: "Voice conversation turn",
        objective: request.transcript.text,
        input: {
          source: "voice_conversation",
          conversationId: request.conversationId,
          transcriptionId: request.transcript.transcriptionId,
        },
      },
      runtimeProfileId: built.runtimeProfileId,
      context: built.context,
      signal: request.signal,
    });
    if (run.status === "cancelled" || request.signal.aborted)
      throw new VoiceConversationError(
        "VOICE_INTERRUPTED",
        "Voice turn was interrupted",
      );
    if (run.status !== "completed")
      throw new VoiceConversationError(
        "VOICE_REASONING_FAILED",
        "Agent runtime did not complete the voice turn",
        run.error?.retryable ?? false,
      );
    return Object.freeze({ runId: run.id, text: responseText(run.output) });
  }
}
