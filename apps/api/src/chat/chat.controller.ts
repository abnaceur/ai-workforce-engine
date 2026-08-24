import {
  Controller,
  DefaultValuePipe,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Body,
  Query,
} from "@nestjs/common";
import type { WorkerChatResult, WorkerChatService } from "@1122/chat";
import type {
  ConversationContext,
  ConversationService,
} from "@1122/conversations";
import type { TaskService } from "@1122/task-core";
import type { Task } from "@1122/task-protocol";
import { CHAT_SERVICE, CONVERSATION_SERVICE, TASK_SERVICE } from "../tokens.js";
import { SendWorkerMessageDto } from "./dto.js";
import { CODEX_CHAT_RESPONDER } from "../tokens.js";
import type {
  CodexConversationResponder,
  CompletedConversationResponse,
} from "../codex/codex-chat.js";

const workerIdPipe = new ParseUUIDPipe({ version: "4" });
const conversationIdPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId")
export class WorkerChatController {
  constructor(
    @Inject(CHAT_SERVICE) private readonly chat: WorkerChatService,
    @Inject(CONVERSATION_SERVICE)
    private readonly conversations: ConversationService,
    @Inject(TASK_SERVICE) private readonly tasks: TaskService,
    @Inject(CODEX_CHAT_RESPONDER)
    private readonly responder: CodexConversationResponder,
  ) {}

  @Post("chat")
  async send(
    @Param("workerId", workerIdPipe) workerId: string,
    @Body() input: SendWorkerMessageDto,
  ): Promise<WorkerChatResult | CompletedConversationResponse> {
    const result = await this.chat.send(workerId, input);
    if (result.outcome === "conversation_response" && this.responder.enabled)
      return this.responder.answer(
        workerId,
        result,
        input.operatorId === "operator-voice"
          ? {
              channel: "voice",
              latencyPriority: true,
              responseStyle: "one brief spoken sentence, at most 25 words",
            }
          : {},
      );
    return result;
  }

  @Get("tasks")
  listTasks(
    @Param("workerId", workerIdPipe) workerId: string,
  ): Promise<readonly Task[]> {
    return this.tasks.list(workerId);
  }

  @Get("conversations/:conversationId")
  context(
    @Param("workerId", workerIdPipe) workerId: string,
    @Param("conversationId", conversationIdPipe) conversationId: string,
    @Query("limit", new DefaultValuePipe(50), new ParseIntPipe()) limit: number,
  ): Promise<ConversationContext> {
    return this.conversations.context(workerId, conversationId, limit);
  }
}
