import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { DomainError } from "@1122/worker-core";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter<DomainError> {
  catch(error: DomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "DOMAIN_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : HttpStatus.CONFLICT;

    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
