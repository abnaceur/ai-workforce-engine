import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import type { WorkerService } from "@1122/worker-core";
import type { Worker } from "@1122/worker-protocol";

import { WORKER_SERVICE } from "../tokens.js";
import { CreateWorkerDto, UpdateWorkerDto } from "./dto.js";

const workerIdPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers")
export class WorkersController {
  constructor(
    @Inject(WORKER_SERVICE) private readonly workers: WorkerService,
  ) {}

  @Post()
  create(@Body() input: CreateWorkerDto): Promise<Worker> {
    return this.workers.create(input);
  }

  @Get()
  list(): Promise<readonly Worker[]> {
    return this.workers.list();
  }

  @Get(":id")
  get(@Param("id", workerIdPipe) id: string): Promise<Worker> {
    return this.workers.get(id);
  }

  @Patch(":id")
  update(
    @Param("id", workerIdPipe) id: string,
    @Body() input: UpdateWorkerDto,
  ): Promise<Worker> {
    if (Object.keys(input).length === 0)
      throw new BadRequestException("At least one worker field is required");
    return this.workers.update(id, input);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id", workerIdPipe) id: string): Promise<void> {
    await this.workers.delete(id);
  }

  @Post(":id/activate")
  @HttpCode(HttpStatus.OK)
  activate(@Param("id", workerIdPipe) id: string): Promise<Worker> {
    return this.workers.activate(id);
  }

  @Post(":id/pause")
  @HttpCode(HttpStatus.OK)
  pause(@Param("id", workerIdPipe) id: string): Promise<Worker> {
    return this.workers.pause(id);
  }

  @Post(":id/resume")
  @HttpCode(HttpStatus.OK)
  resume(@Param("id", workerIdPipe) id: string): Promise<Worker> {
    return this.workers.resume(id);
  }
}
