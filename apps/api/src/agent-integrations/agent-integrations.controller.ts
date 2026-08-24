import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { AGENT_INTEGRATIONS_SERVICE } from "../tokens.js";
import type { AgentIntegrationsService } from "./agent-integrations.service.js";
import { DispatchAgentTaskDto } from "./dto.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId/agent")
export class AgentIntegrationsController {
  constructor(
    @Inject(AGENT_INTEGRATIONS_SERVICE)
    private readonly integrations: AgentIntegrationsService,
  ) {}

  @Get("updates")
  updates(@Param("workerId", uuidPipe) workerId: string) {
    return this.integrations.updates(workerId);
  }

  @Get("tasks")
  tasks(@Param("workerId", uuidPipe) workerId: string) {
    return this.integrations.tasks(workerId);
  }

  @Post("tasks")
  dispatch(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: DispatchAgentTaskDto,
  ) {
    return this.integrations.dispatch(workerId, input);
  }
}
