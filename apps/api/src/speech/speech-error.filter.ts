import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { SpeechTranscriptionError } from "./speech-transcription.js";
import { WebSpeechSynthesisError } from "./speech-synthesis.js";

@Catch(SpeechTranscriptionError, WebSpeechSynthesisError)
export class SpeechTranscriptionErrorFilter implements ExceptionFilter {
  catch(
    error: SpeechTranscriptionError | WebSpeechSynthesisError,
    host: ArgumentsHost,
  ): void {
    const status = error.code.endsWith("_INVALID")
      ? 400
      : error.code.endsWith("_LIMIT")
        ? 413
        : 503;
    host.switchToHttp().getResponse().status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
