import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import { CodexChatUnavailableError, CodexSettingsError } from "./codex-chat.js";

@Catch(CodexChatUnavailableError, CodexSettingsError)
export class CodexChatErrorFilter implements ExceptionFilter {
  catch(
    error: CodexChatUnavailableError | CodexSettingsError,
    host: ArgumentsHost,
  ): void {
    const status =
      error instanceof CodexChatUnavailableError
        ? 503
        : error.code === "CODEX_LOGIN_IN_PROGRESS"
          ? 409
          : error.code === "CODEX_MODEL_UNAVAILABLE" ||
              error.code === "CODEX_MODEL_REASONING_UNSUPPORTED"
            ? 400
            : 502;
    host.switchToHttp().getResponse().status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
