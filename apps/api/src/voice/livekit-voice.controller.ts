import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import type { WorkerService } from "@1122/worker-core";

import { REALTIME_VOICE_SERVICE, WORKER_SERVICE } from "../tokens.js";
import {
  type LiveKitVoiceService,
  type RealtimeVoiceSession,
  type RealtimeVoiceStatus,
} from "./livekit-voice.js";

@Controller()
export class LiveKitVoiceController {
  constructor(
    @Inject(REALTIME_VOICE_SERVICE)
    private readonly voice: LiveKitVoiceService,
    @Inject(WORKER_SERVICE) private readonly workers: WorkerService,
  ) {}

  @Get("settings/voice/realtime")
  status(): RealtimeVoiceStatus {
    return this.voice.status();
  }

  @Post("workers/:workerId/voice/sessions")
  async createSession(
    @Param("workerId", new ParseUUIDPipe({ version: "4" })) workerId: string,
    @Body() body: { readonly voiceId?: unknown },
  ): Promise<RealtimeVoiceSession> {
    const worker = await this.workers.get(workerId);
    return this.voice.createSession(
      worker.id,
      worker.name,
      body?.voiceId,
      worker.languageCode ?? "en",
    );
  }
}
