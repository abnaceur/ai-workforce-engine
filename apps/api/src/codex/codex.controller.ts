import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
} from "@nestjs/common";
import { CODEX_SETTINGS_SERVICE } from "../tokens.js";
import type { CodexRuntimeStatus, CodexSettingsService } from "./codex-chat.js";
import { SelectCodexModelDto } from "./dto.js";

@Controller("settings/codex")
export class CodexController {
  constructor(
    @Inject(CODEX_SETTINGS_SERVICE)
    private readonly settings: CodexSettingsService,
  ) {}

  @Get()
  status(): Promise<CodexRuntimeStatus> {
    return this.settings.status();
  }

  @Post("login")
  @HttpCode(202)
  login() {
    return { login: this.settings.startLogin() };
  }

  @Post("logout")
  logout(): Promise<CodexRuntimeStatus> {
    return this.settings.logout();
  }

  @Put("model")
  selectModel(@Body() input: SelectCodexModelDto): Promise<CodexRuntimeStatus> {
    return this.settings.selectModel(input.model);
  }
}
