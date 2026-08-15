import type { DynamicModule, OnApplicationShutdown } from "@nestjs/common";
import { Inject, Injectable, Module } from "@nestjs/common";
import { InMemoryEventBus, type EventBus } from "@1122/events";
import {
  PostgresWorkerRepository,
  WorkerService,
  type WorkerRepository,
} from "@1122/worker-core";
import type { DataSource } from "typeorm";

import {
  DATABASE_SOURCE,
  EVENT_BUS,
  WORKER_REPOSITORY,
  WORKER_SERVICE,
} from "./tokens.js";
import { WorkersController } from "./workers/workers.controller.js";

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(DATABASE_SOURCE) private readonly dataSource: DataSource,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.dataSource.isInitialized) await this.dataSource.destroy();
  }
}

@Module({})
export class ApiModule {
  static register(
    dataSource: DataSource,
    eventBus: EventBus = new InMemoryEventBus(),
  ): DynamicModule {
    return {
      module: ApiModule,
      controllers: [WorkersController],
      providers: [
        { provide: DATABASE_SOURCE, useValue: dataSource },
        { provide: EVENT_BUS, useValue: eventBus },
        {
          provide: WORKER_REPOSITORY,
          useFactory: (source: DataSource): WorkerRepository =>
            new PostgresWorkerRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: WORKER_SERVICE,
          useFactory: (
            repository: WorkerRepository,
            eventBus: EventBus,
          ): WorkerService => new WorkerService(repository, eventBus),
          inject: [WORKER_REPOSITORY, EVENT_BUS],
        },
        DatabaseLifecycle,
      ],
    };
  }
}
