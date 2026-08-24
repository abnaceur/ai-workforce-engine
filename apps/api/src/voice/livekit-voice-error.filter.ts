import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";

import { RealtimeVoiceUnavailableError } from "./livekit-voice.js";

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(RealtimeVoiceUnavailableError)
export class RealtimeVoiceErrorFilter implements ExceptionFilter<RealtimeVoiceUnavailableError> {
  catch(error: RealtimeVoiceUnavailableError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: error.code,
      message: error.message,
    });
  }
}
