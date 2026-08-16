import "reflect-metadata";

import { timingSafeEqual } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { CapturableWorkstationManager } from "@1122/workstation-client";
import { WorkstationManagerErrorFilter } from "./error.filter.js";
import { WorkstationManagerModule } from "./module.js";

interface AuthRequest {
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

interface AuthResponse {
  status(code: number): AuthResponse;
  json(body: unknown): void;
}

function tokenMatches(actual: unknown, expected: string): boolean {
  if (typeof actual !== "string") return false;
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export async function createWorkstationManagerApplication(
  manager: CapturableWorkstationManager,
  options: { readonly token: string; readonly logger?: false },
): Promise<INestApplication> {
  if (options.token.length < 32)
    throw new Error(
      "Workstation manager token must contain at least 32 characters",
    );
  const app = await NestFactory.create(
    WorkstationManagerModule.register(manager),
    options.logger === undefined ? {} : { logger: options.logger },
  );
  app.use(
    (request: AuthRequest, response: AuthResponse, next: () => void): void => {
      if (
        !tokenMatches(
          request.headers["x-workstation-manager-token"],
          options.token,
        )
      ) {
        response.status(401).json({
          statusCode: 401,
          code: "WORKSTATION_MANAGER_UNAUTHORIZED",
          message: "Authentication required",
        });
        return;
      }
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
  app.useGlobalFilters(new WorkstationManagerErrorFilter());
  app.enableShutdownHooks();
  return app;
}
