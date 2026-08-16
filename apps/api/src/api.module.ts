import type { DynamicModule, OnApplicationShutdown } from "@nestjs/common";
import { Inject, Injectable, Module } from "@nestjs/common";
import { InMemoryEventBus, type EventBus } from "@1122/events";
import {
  PostgresSkillRepository,
  SkillFileLoader,
  SkillService,
  type SkillRepository,
} from "@1122/skills";
import {
  DomainService,
  PostgresDomainRepository,
  PostgresWorkerRepository,
  WorkerService,
  type DomainRepository,
  type WorkerRepository,
} from "@1122/worker-core";
import type { DataSource } from "typeorm";
import { RuleBasedChatIntentRouter, WorkerChatService } from "@1122/chat";
import {
  ConversationService,
  PostgresConversationRepository,
} from "@1122/conversations";
import {
  PostgresTaskRepository,
  TaskService,
  type TaskRepository,
} from "@1122/task-core";
import {
  PostgresRecruitmentRepository,
  RecruitmentService,
} from "@1122/recruitment";
import {
  PostgresWorkerTemplateRepository,
  WorkerTemplateService,
} from "@1122/worker-templates";
import {
  MarketingResearchService,
  PostgresMarketingContentRepository,
  PostgresMarketingResearchRepository,
} from "@1122/marketing";

import {
  DATABASE_SOURCE,
  CHAT_SERVICE,
  CONVERSATION_REPOSITORY,
  CONVERSATION_SERVICE,
  DOMAIN_REPOSITORY,
  DOMAIN_SERVICE,
  EVENT_BUS,
  RECRUITMENT_REPOSITORY,
  RECRUITMENT_SERVICE,
  SKILL_REPOSITORY,
  SKILL_SERVICE,
  TASK_REPOSITORY,
  TASK_SERVICE,
  WORKER_REPOSITORY,
  WORKER_SERVICE,
  WORKER_TEMPLATE_REPOSITORY,
  WORKER_TEMPLATE_SERVICE,
  WORKER_DETAIL_SERVICE,
  WORKER_CONFIGURATION_SERVICE,
  MARKETING_RESEARCH_REPOSITORY,
  MARKETING_RESEARCH_SERVICE,
  MARKETING_CONTENT_REPOSITORY,
} from "./tokens.js";
import { DomainsController } from "./domains/domains.controller.js";
import {
  SkillsController,
  WorkerSkillsController,
} from "./skills/skills.controller.js";
import { WorkersController } from "./workers/workers.controller.js";
import { WorkerChatController } from "./chat/chat.controller.js";
import { WorkerDetailController } from "./worker-detail/worker-detail.controller.js";
import { WorkerDetailService } from "./worker-detail/worker-detail.service.js";
import { WorkerConfigurationController } from "./worker-configuration/worker-configuration.controller.js";
import { WorkerConfigurationService } from "./worker-configuration/worker-configuration.service.js";
import { RecruitmentController } from "./recruitment/recruitment.controller.js";
import { WorkerTemplatesController } from "./worker-templates/worker-templates.controller.js";
import { MarketingController } from "./marketing/marketing.controller.js";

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
    skillsRoot = "skills",
    runtimeProfileIds: readonly string[] = ["codex-default"],
  ): DynamicModule {
    return {
      module: ApiModule,
      controllers: [
        DomainsController,
        SkillsController,
        WorkerSkillsController,
        WorkersController,
        WorkerChatController,
        WorkerDetailController,
        WorkerConfigurationController,
        RecruitmentController,
        WorkerTemplatesController,
        MarketingController,
      ],
      providers: [
        { provide: DATABASE_SOURCE, useValue: dataSource },
        { provide: EVENT_BUS, useValue: eventBus },
        {
          provide: RECRUITMENT_REPOSITORY,
          useFactory: (source: DataSource): PostgresRecruitmentRepository =>
            new PostgresRecruitmentRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: WORKER_TEMPLATE_REPOSITORY,
          useFactory: (source: DataSource): PostgresWorkerTemplateRepository =>
            new PostgresWorkerTemplateRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: MARKETING_RESEARCH_REPOSITORY,
          useFactory: (
            source: DataSource,
          ): PostgresMarketingResearchRepository =>
            new PostgresMarketingResearchRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: MARKETING_CONTENT_REPOSITORY,
          useFactory: (
            source: DataSource,
          ): PostgresMarketingContentRepository =>
            new PostgresMarketingContentRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: SKILL_REPOSITORY,
          useFactory: (source: DataSource): SkillRepository =>
            new PostgresSkillRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: SKILL_SERVICE,
          useFactory: (repository: SkillRepository): SkillService =>
            new SkillService(repository, new SkillFileLoader(skillsRoot)),
          inject: [SKILL_REPOSITORY],
        },
        {
          provide: DOMAIN_REPOSITORY,
          useFactory: (source: DataSource): DomainRepository =>
            new PostgresDomainRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: DOMAIN_SERVICE,
          useFactory: (repository: DomainRepository): DomainService =>
            new DomainService(repository),
          inject: [DOMAIN_REPOSITORY],
        },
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
        {
          provide: CONVERSATION_REPOSITORY,
          useFactory: (source: DataSource): PostgresConversationRepository =>
            new PostgresConversationRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: CONVERSATION_SERVICE,
          useFactory: (
            repository: PostgresConversationRepository,
            eventBus: EventBus,
          ): ConversationService =>
            new ConversationService(repository, eventBus),
          inject: [CONVERSATION_REPOSITORY, EVENT_BUS],
        },
        {
          provide: TASK_REPOSITORY,
          useFactory: (source: DataSource): TaskRepository =>
            new PostgresTaskRepository(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: TASK_SERVICE,
          useFactory: (
            repository: TaskRepository,
            eventBus: EventBus,
          ): TaskService => new TaskService(repository, eventBus),
          inject: [TASK_REPOSITORY, EVENT_BUS],
        },
        {
          provide: CHAT_SERVICE,
          useFactory: (
            workers: WorkerService,
            conversations: ConversationService,
            tasks: TaskService,
          ): WorkerChatService =>
            new WorkerChatService(
              workers,
              conversations,
              tasks,
              new RuleBasedChatIntentRouter(),
            ),
          inject: [WORKER_SERVICE, CONVERSATION_SERVICE, TASK_SERVICE],
        },
        {
          provide: WORKER_DETAIL_SERVICE,
          useFactory: (
            source: DataSource,
            workers: WorkerService,
            domains: DomainService,
            tasks: TaskService,
            skills: SkillService,
          ): WorkerDetailService =>
            new WorkerDetailService(source, workers, domains, tasks, skills),
          inject: [
            DATABASE_SOURCE,
            WORKER_SERVICE,
            DOMAIN_SERVICE,
            TASK_SERVICE,
            SKILL_SERVICE,
          ],
        },
        {
          provide: WORKER_CONFIGURATION_SERVICE,
          useFactory: (source: DataSource): WorkerConfigurationService =>
            new WorkerConfigurationService(source),
          inject: [DATABASE_SOURCE],
        },
        {
          provide: RECRUITMENT_SERVICE,
          useFactory: (
            repository: PostgresRecruitmentRepository,
            workers: WorkerService,
          ): RecruitmentService =>
            new RecruitmentService(repository, workers, runtimeProfileIds),
          inject: [RECRUITMENT_REPOSITORY, WORKER_SERVICE],
        },
        {
          provide: WORKER_TEMPLATE_SERVICE,
          useFactory: (
            repository: PostgresWorkerTemplateRepository,
          ): WorkerTemplateService => new WorkerTemplateService(repository),
          inject: [WORKER_TEMPLATE_REPOSITORY],
        },
        {
          provide: MARKETING_RESEARCH_SERVICE,
          useFactory: (
            repository: PostgresMarketingResearchRepository,
          ): MarketingResearchService =>
            new MarketingResearchService(repository),
          inject: [MARKETING_RESEARCH_REPOSITORY],
        },
        DatabaseLifecycle,
      ],
    };
  }
}
