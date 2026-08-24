import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import { AgentIntegrationError } from "./digital-marketing.client.js";

@Catch(AgentIntegrationError)
export class AgentIntegrationErrorFilter implements ExceptionFilter {
  catch(error: AgentIntegrationError, host: ArgumentsHost): void {
    const status = error.code === "AGENT_TASK_REJECTED" ? 400 : 503;
    host.switchToHttp().getResponse().status(status).json({
      statusCode: status,
      code: error.code,
      message: error.message,
    });
  }
}
