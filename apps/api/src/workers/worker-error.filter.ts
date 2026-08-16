import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { WorkerError } from "@1122/worker-core";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(WorkerError)
export class WorkerErrorFilter implements ExceptionFilter<WorkerError> {
  catch(error: WorkerError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "WORKER_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "DUPLICATE_WORKER_SLUG" ||
            error.code === "INVALID_WORKER_STATE" ||
            error.code === "WORKER_NOT_READY"
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;

    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
