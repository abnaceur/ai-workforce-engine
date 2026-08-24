import {
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { WORKER_UPDATE_SERVICE } from "../tokens.js";
import { AskWorkerUpdateDto } from "./dto.js";
import type {
  WorkerUpdateResult,
  WorkerUpdateService,
} from "./worker-update.service.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId/updates")
export class WorkerUpdatesController {
  constructor(
    @Inject(WORKER_UPDATE_SERVICE)
    private readonly updates: WorkerUpdateService,
  ) {}

  @Post()
  ask(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: AskWorkerUpdateDto,
  ): Promise<WorkerUpdateResult> {
    return this.updates.ask(workerId, input);
  }
}
