import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { type INestApplication, Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { InMemoryEventBus, type EventBus } from "@1122/events";
import { RealtimeGateway } from "@1122/realtime";
import { resolve } from "node:path";
import type { DataSource } from "typeorm";

import { ApiModule } from "./api.module.js";
import { DomainErrorFilter } from "./domains/domain-error.filter.js";
import { SkillErrorFilter } from "./skills/skill-error.filter.js";
import { WorkerErrorFilter } from "./workers/worker-error.filter.js";
import { ChatErrorFilter } from "./chat/chat-error.filter.js";
import { RecruitmentErrorFilter } from "./recruitment/recruitment-error.filter.js";
import { WorkerTemplateErrorFilter } from "./worker-templates/worker-template-error.filter.js";
import { MarketingResearchErrorFilter } from "./marketing/marketing-error.filter.js";
import { CodexChatErrorFilter } from "./codex/codex-error.filter.js";
import { AgentIntegrationErrorFilter } from "./agent-integrations/agent-integration-error.filter.js";
import type {
  CodexChatRuntimeBundle,
  CodexSettingsService,
} from "./codex/codex-chat.js";
import type { DigitalMarketingAgentClient } from "./agent-integrations/digital-marketing.client.js";
import type { SpeechTranscriptionConfiguration } from "./speech/speech-transcription.js";
import type { WebSpeechSynthesisConfiguration } from "./speech/speech-synthesis.js";
import { SpeechTranscriptionErrorFilter } from "./speech/speech-error.filter.js";
import type { LiveKitVoiceConfiguration } from "./voice/livekit-voice.js";
import { RealtimeVoiceErrorFilter } from "./voice/livekit-voice-error.filter.js";

export interface ApiApplicationOptions {
  readonly logger?: false;
  readonly eventBus?: EventBus;
  readonly realtimeSecret?: string;
  readonly skillsRoot?: string;
  readonly runtimeProfileIds?: readonly string[];
  readonly codexChat?: CodexChatRuntimeBundle & {
    readonly settings?: CodexSettingsService;
  };
  readonly digitalMarketingClient?: DigitalMarketingAgentClient;
  readonly speechTranscription?: SpeechTranscriptionConfiguration;
  readonly speechSynthesis?: WebSpeechSynthesisConfiguration;
  readonly liveKitVoice?: LiveKitVoiceConfiguration;
}

interface AccessRequest {
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly method: string;
  readonly path: string;
}

interface AccessResponse {
  readonly statusCode: number;
  setHeader(name: string, value: string): void;
  once(event: "finish", listener: () => void): void;
}

function validRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(value);
}

export async function createApiApplication(
  dataSource: DataSource,
  options: ApiApplicationOptions = {},
): Promise<INestApplication> {
  const eventBus = options.eventBus ?? new InMemoryEventBus();
  const app = await NestFactory.create(
    ApiModule.register(
      dataSource,
      eventBus,
      options.skillsRoot ?? resolve(process.cwd(), "skills"),
      options.runtimeProfileIds ?? ["codex-default"],
      options.codexChat,
      options.digitalMarketingClient,
      options.speechTranscription,
      options.speechSynthesis,
      options.liveKitVoice,
    ),
    {
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    },
  );
  const accessLogger = new Logger("HttpAccess");
  app.use(
    (
      request: AccessRequest,
      response: AccessResponse,
      next: () => void,
    ): void => {
      const suppliedRequestId = request.headers["x-request-id"];
      const requestId = validRequestId(suppliedRequestId)
        ? suppliedRequestId
        : randomUUID();
      const startedAt = performance.now();
      response.setHeader("x-request-id", requestId);
      response.once("finish", () => {
        if (options.logger !== false)
          accessLogger.log(
            JSON.stringify({
              event: "http.request.completed",
              requestId,
              method: request.method,
              path: request.path,
              statusCode: response.statusCode,
              durationMs:
                Math.round((performance.now() - startedAt) * 100) / 100,
            }),
          );
      });
      next();
    },
  );
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      stopAtFirstError: false,
    }),
  );
  app.useGlobalFilters(
    new RealtimeVoiceErrorFilter(),
    new SpeechTranscriptionErrorFilter(),
    new AgentIntegrationErrorFilter(),
    new CodexChatErrorFilter(),
    new MarketingResearchErrorFilter(),
    new WorkerTemplateErrorFilter(),
    new RecruitmentErrorFilter(),
    new ChatErrorFilter(),
    new WorkerErrorFilter(),
    new DomainErrorFilter(),
    new SkillErrorFilter(),
  );
  if (options.realtimeSecret) {
    const gateway = new RealtimeGateway(app.getHttpServer(), eventBus, {
      secret: options.realtimeSecret,
    });
    app.getHttpServer().once("close", () => gateway.dispose());
  }
  app.enableShutdownHooks();
  return app;
}
