import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { SkillError } from "@1122/skills";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(SkillError)
export class SkillErrorFilter implements ExceptionFilter<SkillError> {
  catch(error: SkillError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "SKILL_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "SKILL_VERSION_CONFLICT"
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
