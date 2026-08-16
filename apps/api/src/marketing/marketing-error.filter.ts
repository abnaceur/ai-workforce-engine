import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { MarketingResearchError } from "@1122/marketing";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(MarketingResearchError)
export class MarketingResearchErrorFilter implements ExceptionFilter<MarketingResearchError> {
  catch(error: MarketingResearchError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error.code === "MARKETING_CONTENT_NOT_FOUND"
        ? HttpStatus.NOT_FOUND
        : error.code === "MARKETING_CONTENT_STAGE_CONFLICT" ||
            error.code === "MARKETING_CONTENT_APPROVAL_INVALID"
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    response.status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
