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
} from "@nestjs/common";
import type { SkillService } from "@1122/skills";
import type { LoadedSkill, Skill } from "@1122/worker-protocol";

import { SKILL_SERVICE } from "../tokens.js";
import { RegisterSkillDto } from "./dto.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("skills")
export class SkillsController {
  constructor(@Inject(SKILL_SERVICE) private readonly skills: SkillService) {}

  @Post("register")
  register(@Body() input: RegisterSkillDto): Promise<LoadedSkill> {
    return this.skills.register(input.definitionPath);
  }

  @Get()
  list(): Promise<readonly Skill[]> {
    return this.skills.list();
  }

  @Get(":id")
  get(@Param("id", uuidPipe) id: string): Promise<LoadedSkill> {
    return this.skills.get(id);
  }
}

@Controller("workers/:workerId/skills")
export class WorkerSkillsController {
  constructor(@Inject(SKILL_SERVICE) private readonly skills: SkillService) {}

  @Get()
  list(
    @Param("workerId", uuidPipe) workerId: string,
  ): Promise<readonly Skill[]> {
    return this.skills.listForWorker(workerId);
  }

  @Post(":skillId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async assign(
    @Param("workerId", uuidPipe) workerId: string,
    @Param("skillId", uuidPipe) skillId: string,
  ): Promise<void> {
    await this.skills.assign(workerId, skillId);
  }

  @Delete(":skillId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async unassign(
    @Param("workerId", uuidPipe) workerId: string,
    @Param("skillId", uuidPipe) skillId: string,
  ): Promise<void> {
    await this.skills.unassign(workerId, skillId);
  }
}
