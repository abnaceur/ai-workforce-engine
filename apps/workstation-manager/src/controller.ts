import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import type {
  CapturableWorkstationManager,
  ManagedWorkstation,
  WorkstationExecResult,
  WorkstationFileResult,
  WorkstationScreenCapture,
  WorkstationScreenStream,
} from "@1122/workstation-client";
import {
  CreateWorkstationDto,
  CaptureScreenDto,
  DestroyWorkstationQueryDto,
  ExecWorkstationDto,
  ReadFileQueryDto,
  ReadLogsQueryDto,
  ReadScreenFrameQueryDto,
  StartScreenStreamDto,
  WriteWorkstationFileDto,
} from "./dto.js";
import { WORKSTATION_MANAGER } from "./tokens.js";

const workstationIdPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workstations")
export class WorkstationController {
  constructor(
    @Inject(WORKSTATION_MANAGER)
    private readonly manager: CapturableWorkstationManager,
  ) {}

  @Post()
  create(@Body() input: CreateWorkstationDto): Promise<ManagedWorkstation> {
    return this.manager.create(input);
  }

  @Get(":id")
  status(
    @Param("id", workstationIdPipe) id: string,
  ): Promise<ManagedWorkstation> {
    return this.manager.status(id);
  }

  @Get(":id/health")
  async health(
    @Param("id", workstationIdPipe) id: string,
  ): Promise<{ readonly status: string }> {
    return { status: await this.manager.health(id) };
  }

  @Post(":id/start")
  start(
    @Param("id", workstationIdPipe) id: string,
  ): Promise<ManagedWorkstation> {
    return this.manager.start(id);
  }

  @Post(":id/stop")
  stop(
    @Param("id", workstationIdPipe) id: string,
  ): Promise<ManagedWorkstation> {
    return this.manager.stop(id);
  }

  @Post(":id/restart")
  restart(
    @Param("id", workstationIdPipe) id: string,
  ): Promise<ManagedWorkstation> {
    return this.manager.restart(id);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  destroy(
    @Param("id", workstationIdPipe) id: string,
    @Query() query: DestroyWorkstationQueryDto,
  ): Promise<void> {
    return this.manager.destroy({
      workstationId: id,
      retainWorkspace: query.retainWorkspace ?? false,
    });
  }

  @Post(":id/exec")
  exec(
    @Param("id", workstationIdPipe) id: string,
    @Body() input: ExecWorkstationDto,
  ): Promise<WorkstationExecResult> {
    return this.manager.exec({ workstationId: id, ...input });
  }

  @Post(":id/files")
  @HttpCode(HttpStatus.NO_CONTENT)
  writeFile(
    @Param("id", workstationIdPipe) id: string,
    @Body() input: WriteWorkstationFileDto,
  ): Promise<void> {
    return this.manager.writeFile({ workstationId: id, ...input });
  }

  @Get(":id/files")
  readFile(
    @Param("id", workstationIdPipe) id: string,
    @Query() query: ReadFileQueryDto,
  ): Promise<WorkstationFileResult> {
    return this.manager.readFile({ workstationId: id, ...query });
  }

  @Get(":id/logs")
  async readLogs(
    @Param("id", workstationIdPipe) id: string,
    @Query() query: ReadLogsQueryDto,
  ): Promise<{ readonly logs: string }> {
    return {
      logs: await this.manager.readLogs({ workstationId: id, ...query }),
    };
  }

  @Post(":id/screen/captures")
  captureScreen(
    @Param("id", workstationIdPipe) id: string,
    @Body() input: CaptureScreenDto,
  ): Promise<WorkstationScreenCapture> {
    return this.manager.captureScreen({ workstationId: id, ...input });
  }

  @Post(":id/screen/streams")
  startScreenStream(
    @Param("id", workstationIdPipe) id: string,
    @Body() input: StartScreenStreamDto,
  ): Promise<WorkstationScreenStream> {
    return this.manager.startScreenStream({ workstationId: id, ...input });
  }

  @Get(":id/screen/streams/:streamId/frame")
  readScreenStreamFrame(
    @Param("id", workstationIdPipe) id: string,
    @Param("streamId", workstationIdPipe) streamId: string,
    @Query() query: ReadScreenFrameQueryDto,
  ): Promise<WorkstationScreenCapture> {
    return this.manager.readScreenStreamFrame({
      workstationId: id,
      streamId,
      ...query,
    });
  }

  @Delete(":id/screen/streams/:streamId")
  @HttpCode(HttpStatus.NO_CONTENT)
  stopScreenStream(
    @Param("id", workstationIdPipe) id: string,
    @Param("streamId", workstationIdPipe) streamId: string,
  ): Promise<void> {
    return this.manager.stopScreenStream({ workstationId: id, streamId });
  }
}
