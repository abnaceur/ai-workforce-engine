import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { WorkstationManagerError } from "./service.js";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(WorkstationManagerError)
export class WorkstationManagerErrorFilter
  implements ExceptionFilter<WorkstationManagerError>
{
  catch(error: WorkstationManagerError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "WORKSTATION_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "WORKSTATION_ALREADY_EXISTS"
          ? HttpStatus.CONFLICT
          : error.retryable
            ? HttpStatus.SERVICE_UNAVAILABLE
            : HttpStatus.BAD_REQUEST;
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
