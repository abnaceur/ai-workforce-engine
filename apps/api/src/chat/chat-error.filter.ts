import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from "@nestjs/common";
import { ChatValidationError } from "@1122/chat";
import {
  ConversationNotFoundError,
  ConversationReferenceError,
  ConversationValidationError,
} from "@1122/conversations";
import {
  DuplicateTaskIdempotencyError,
  TaskReferenceError,
  TaskValidationError,
} from "@1122/task-core";

type ChatError =
  | ChatValidationError
  | ConversationNotFoundError
  | ConversationReferenceError
  | ConversationValidationError
  | DuplicateTaskIdempotencyError
  | TaskReferenceError
  | TaskValidationError;
interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

@Catch(
  ChatValidationError,
  ConversationNotFoundError,
  ConversationReferenceError,
  ConversationValidationError,
  DuplicateTaskIdempotencyError,
  TaskReferenceError,
  TaskValidationError,
)
export class ChatErrorFilter implements ExceptionFilter<ChatError> {
  catch(error: ChatError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    const status =
      error instanceof ConversationNotFoundError
        ? HttpStatus.NOT_FOUND
        : error instanceof DuplicateTaskIdempotencyError
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
    response
      .status(status)
      .json({ statusCode: status, code: error.code, message: error.message });
  }
}
