import { cli, ServerOptions } from "@livekit/agents";
import { fileURLToPath } from "node:url";

import { loadVoiceAgentConfiguration } from "./config.js";

const configuration = loadVoiceAgentConfiguration();

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(new URL("./agent.js", import.meta.url)),
    agentName: configuration.agentName,
    loadFunc: configuration.forceAvailable ? async () => 0 : undefined,
    loadThreshold: configuration.loadThreshold,
  }),
);
