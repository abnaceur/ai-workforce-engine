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
import type {
  WorkerTemplate,
  WorkerTemplateService,
  WorkerTemplateVersion,
} from "@1122/worker-templates";

import { WORKER_TEMPLATE_SERVICE } from "../tokens.js";
import { CreateWorkerTemplateDto, UpdateWorkerTemplateDto } from "./dto.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("worker-templates")
export class WorkerTemplatesController {
  constructor(
    @Inject(WORKER_TEMPLATE_SERVICE)
    private readonly templates: WorkerTemplateService,
  ) {}

  @Post()
  create(@Body() input: CreateWorkerTemplateDto): Promise<WorkerTemplate> {
    if (
      !input.slug ||
      !input.name ||
      !input.role ||
      !input.domainId ||
      !input.runtimeProfileId
    )
      throw new BadRequestException(
        "slug, name, role, domainId, and runtimeProfileId are required",
      );
    return this.templates.create({
      ...input,
      description: input.description ?? "",
      defaultSkillIds: input.defaultSkillIds ?? [],
      defaultTools: input.defaultTools ?? [],
    });
  }

  @Get()
  list(): Promise<readonly WorkerTemplate[]> {
    return this.templates.list();
  }

  @Get(":id/versions")
  versions(
    @Param("id", uuidPipe) id: string,
  ): Promise<readonly WorkerTemplateVersion[]> {
    return this.templates.versions(id);
  }

  @Get(":id")
  get(@Param("id", uuidPipe) id: string): Promise<WorkerTemplate> {
    return this.templates.get(id);
  }

  @Patch(":id")
  update(
    @Param("id", uuidPipe) id: string,
    @Body() input: UpdateWorkerTemplateDto,
  ): Promise<WorkerTemplate> {
    const { version, ...fields } = input;
    return this.templates.update(id, { ...fields, expectedVersion: version });
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id", uuidPipe) id: string): Promise<void> {
    await this.templates.delete(id);
  }
}
