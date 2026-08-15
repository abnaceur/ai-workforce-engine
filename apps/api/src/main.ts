import { loadConfig } from "@1122/config";
import {
  initializeDatabase,
  loadDatabaseConfig,
  migrateDatabase,
} from "@1122/database";

import { createApiApplication } from "./application.js";

const config = loadConfig();
const dataSource = await initializeDatabase(loadDatabaseConfig());
await migrateDatabase(dataSource);

const app = await createApiApplication(dataSource);
await app.listen(config.server.port, config.server.host);
