import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";

import { WORKER_CONFIGURATION_SERVICE } from "../tokens.js";
import {
  ConfigureWorkerToolDto,
  WorkerRemoteServerDto,
  WorkerRemoteServerIdentityDto,
} from "./dto.js";
import type {
  CreationTool,
  WorkerConfigurationService,
  WorkerCreationCatalog,
  WorkerRemoteServerView,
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

  @Get("workers/:workerId/remote-server")
  remoteServer(
    @Param("workerId", uuidPipe) workerId: string,
  ): Promise<WorkerRemoteServerView> {
    return this.configuration.remoteServer(workerId);
  }

  @Post("workers/:workerId/remote-server/ssh-key")
  ensureRemoteServerIdentity(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: WorkerRemoteServerIdentityDto,
  ): Promise<WorkerRemoteServerView> {
    return this.configuration.ensureRemoteServerIdentity(
      workerId,
      input.operatorId,
    );
  }

  @Put("workers/:workerId/remote-server")
  configureRemoteServer(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: WorkerRemoteServerDto,
  ): Promise<WorkerRemoteServerView> {
    return this.configuration.configureRemoteServer(
      workerId,
      input,
      input.operatorId,
    );
  }
}
