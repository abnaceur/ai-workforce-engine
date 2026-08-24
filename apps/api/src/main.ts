import { loadConfig } from "@1122/config";
import { resolve } from "node:path";
import {
  initializeDatabase,
  loadDatabaseConfig,
  migrateDatabase,
} from "@1122/database";

import { createApiApplication } from "./application.js";
import { webSpeechConfiguration } from "./speech/speech-transcription.js";
import { webSpeechSynthesisConfiguration } from "./speech/speech-synthesis.js";
import { loadLiveKitVoiceConfiguration } from "./voice/livekit-voice.js";

const config = loadConfig();
const dataSource = await initializeDatabase(loadDatabaseConfig());
await migrateDatabase(dataSource);
if (!config.security.internalSecret)
  throw new Error(
    "WORKFORCE_INTERNAL_SECRET is required by the realtime gateway",
  );

const app = await createApiApplication(dataSource, {
  realtimeSecret: config.security.internalSecret,
  skillsRoot: resolve(process.cwd(), config.skills.root),
  runtimeProfileIds: config.runtime.profileIds,
  speechTranscription: webSpeechConfiguration(config.speech.stt),
  speechSynthesis: webSpeechSynthesisConfiguration(config.speech.tts),
  liveKitVoice: loadLiveKitVoiceConfiguration(),
});
await app.listen(config.server.port, config.server.host);
