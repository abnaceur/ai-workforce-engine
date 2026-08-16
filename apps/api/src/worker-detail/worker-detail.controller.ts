import { Controller, Get, Inject, Param, ParseUUIDPipe } from "@nestjs/common";

import { WORKER_DETAIL_SERVICE } from "../tokens.js";
import type {
  WorkerDetailService,
  WorkerDetailView,
} from "./worker-detail.service.js";

const uuidPipe = new ParseUUIDPipe({ version: "4" });

@Controller("workers/:workerId/detail")
export class WorkerDetailController {
  constructor(
    @Inject(WORKER_DETAIL_SERVICE)
    private readonly details: WorkerDetailService,
  ) {}

  @Get()
  get(
    @Param("workerId", uuidPipe) workerId: string,
  ): Promise<WorkerDetailView> {
    return this.details.get(workerId);
  }
}
