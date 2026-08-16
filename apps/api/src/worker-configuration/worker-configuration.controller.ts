import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
} from "@nestjs/common";

import { WORKER_CONFIGURATION_SERVICE } from "../tokens.js";
import { ConfigureWorkerToolDto } from "./dto.js";
import type {
  CreationTool,
  WorkerConfigurationService,
  WorkerCreationCatalog,
} from "./worker-configuration.service.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller()
export class WorkerConfigurationController {
  constructor(
    @Inject(WORKER_CONFIGURATION_SERVICE)
    private readonly configuration: WorkerConfigurationService,
  ) {}

  @Get("worker-creation/catalog")
  catalog(): Promise<WorkerCreationCatalog> {
    return this.configuration.catalog();
  }

  @Put("workers/:workerId/tools/:toolId")
  configureTool(
    @Param("workerId", uuidPipe) workerId: string,
    @Param("toolId", uuidPipe) toolId: string,
    @Body() input: ConfigureWorkerToolDto,
  ): Promise<CreationTool> {
    return this.configuration.configureTool(
      workerId,
      toolId,
      input.permissions,
      input.operatorId,
    );
  }
}
