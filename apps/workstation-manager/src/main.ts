import {
  DEFAULT_WORKER_WORKSTATION_PROFILE,
  LINUX_MEDIA_WORKSTATION_PROFILE,
  MOUNIR_WORKSTATION_PROFILE,
} from "@1122/workstation-client";
import { createWorkstationManagerApplication } from "./application.js";
import { loadWorkstationManagerConfig } from "./config.js";
import { DockerCliRunner } from "./runner.js";
import { DockerWorkstationManager } from "./service.js";

const config = loadWorkstationManagerConfig();
const manager = new DockerWorkstationManager({
  runner: new DockerCliRunner(),
  profiles: [
    DEFAULT_WORKER_WORKSTATION_PROFILE,
    MOUNIR_WORKSTATION_PROFILE,
    LINUX_MEDIA_WORKSTATION_PROFILE,
  ],
});
const app = await createWorkstationManagerApplication(manager, {
  token: config.token,
});
await app.listen(config.port, config.host);
