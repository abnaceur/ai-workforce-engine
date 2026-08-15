import { initializeDatabase, migrateDatabase } from "../database.js";
import { loadDatabaseConfig } from "../config.js";

const dataSource = await initializeDatabase(loadDatabaseConfig());

try {
  const before = await dataSource.showMigrations();
  await migrateDatabase(dataSource);
  const pending = await dataSource.showMigrations();
  process.stdout.write(
    before
      ? "Database migrations applied successfully.\n"
      : "Database schema is already current.\n",
  );
  if (pending) throw new Error("Database still has pending migrations");
} finally {
  await dataSource.destroy();
}
