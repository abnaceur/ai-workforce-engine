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
    response.status(HttpStatus.BAD_REQUEST).json({
      statusCode: HttpStatus.BAD_REQUEST,
      code: error.code,
      message: error.message,
    });
  }
}
