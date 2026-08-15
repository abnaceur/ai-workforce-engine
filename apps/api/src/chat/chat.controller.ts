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

const workerIdPipe = new ParseUUIDPipe({ version: "4" });
const conversationIdPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId")
export class WorkerChatController {
  constructor(
    @Inject(CHAT_SERVICE) private readonly chat: WorkerChatService,
    @Inject(CONVERSATION_SERVICE)
    private readonly conversations: ConversationService,
    @Inject(TASK_SERVICE) private readonly tasks: TaskService,
  ) {}

  @Post("chat")
  send(
    @Param("workerId", workerIdPipe) workerId: string,
    @Body() input: SendWorkerMessageDto,
  ): Promise<WorkerChatResult> {
    return this.chat.send(workerId, input);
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
