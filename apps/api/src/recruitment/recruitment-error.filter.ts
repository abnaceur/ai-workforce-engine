import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { RecruitmentError } from "@1122/recruitment";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(RecruitmentError)
export class RecruitmentErrorFilter implements ExceptionFilter<RecruitmentError> {
  catch(error: RecruitmentError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "RECRUITMENT_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "RECRUITMENT_INVALID_STATE"
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
