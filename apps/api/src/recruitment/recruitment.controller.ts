import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import type {
  HireResult,
  Recruitment,
  RecruitmentService,
} from "@1122/recruitment";

import { RECRUITMENT_SERVICE } from "../tokens.js";
import { OperatorDto, StartRecruitmentDto } from "./dto.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId/recruitment")
export class RecruitmentController {
  constructor(
    @Inject(RECRUITMENT_SERVICE)
    private readonly recruitment: RecruitmentService,
  ) {}

  @Post()
  start(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: StartRecruitmentDto,
  ): Promise<Recruitment> {
    return this.recruitment.start(workerId, input);
  }

  @Get()
  get(@Param("workerId", uuidPipe) workerId: string): Promise<Recruitment> {
    return this.recruitment.get(workerId);
  }

  @Post("readiness")
  evaluate(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: OperatorDto,
  ): Promise<Recruitment> {
    return this.recruitment.evaluate(workerId, input.operatorId);
  }

  @Post("hire")
  hire(
    @Param("workerId", uuidPipe) workerId: string,
    @Body() input: OperatorDto,
  ): Promise<HireResult> {
    return this.recruitment.hire(workerId, input.operatorId);
  }
}
