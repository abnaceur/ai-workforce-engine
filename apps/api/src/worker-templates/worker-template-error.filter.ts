import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { WorkerTemplateError } from "@1122/worker-templates";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(WorkerTemplateError)
export class WorkerTemplateErrorFilter implements ExceptionFilter<WorkerTemplateError> {
  catch(error: WorkerTemplateError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "WORKER_TEMPLATE_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "WORKER_TEMPLATE_REFERENCE_INVALID"
          ? HttpStatus.BAD_REQUEST
          : HttpStatus.CONFLICT;
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
