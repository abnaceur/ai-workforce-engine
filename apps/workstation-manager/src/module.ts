import type { DynamicModule } from "@nestjs/common";
import { Module } from "@nestjs/common";
import type { WorkstationManager } from "@1122/workstation-client";
import { WorkstationController } from "./controller.js";
import { WORKSTATION_MANAGER } from "./tokens.js";

@Module({})
export class WorkstationManagerModule {
  static register(manager: WorkstationManager): DynamicModule {
    return {
      module: WorkstationManagerModule,
      controllers: [WorkstationController],
      providers: [{ provide: WORKSTATION_MANAGER, useValue: manager }],
    };
  }
}
