import { loadDatabaseConfig } from "../config.js";
import { initializeDatabase } from "../database.js";
import { seedSystemData } from "../seed.js";

const dataSource = await initializeDatabase(loadDatabaseConfig());

try {
  const result = await seedSystemData(dataSource);
  process.stdout.write(
    `System data seeded successfully (digitalMarketingDomainId=${result.digitalMarketingDomainId}, mounirAvatarId=${result.mounirAvatarId}).\n`,
  );
} finally {
  await dataSource.destroy();
}
