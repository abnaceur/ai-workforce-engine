import "reflect-metadata";

import { DataSource, type EntityManager } from "typeorm";

import type { DatabaseConfig } from "./config.js";
import { InitialWorkforceSchema1722000000000 } from "./migrations/1722000000000-InitialWorkforceSchema.js";
import { DomainVersioning1722000001000 } from "./migrations/1722000001000-DomainVersioning.js";
import { SkillDefinitions1722000002000 } from "./migrations/1722000002000-SkillDefinitions.js";
import { PermissionPolicies1722000003000 } from "./migrations/1722000003000-PermissionPolicies.js";
import { WorkspaceFiles1722000004000 } from "./migrations/1722000004000-WorkspaceFiles.js";
import { TaskEngine1722000005000 } from "./migrations/1722000005000-TaskEngine.js";
import { TaskPlanning1722000006000 } from "./migrations/1722000006000-TaskPlanning.js";
import { ApprovalRequests1722000007000 } from "./migrations/1722000007000-ApprovalRequests.js";
import { MemoryRetrieval1722000008000 } from "./migrations/1722000008000-MemoryRetrieval.js";
import { Conversations1722000009000 } from "./migrations/1722000009000-Conversations.js";
import { KnowledgeBase1722000010000 } from "./migrations/1722000010000-KnowledgeBase.js";
import { AvatarRegistry1722000011000 } from "./migrations/1722000011000-AvatarRegistry.js";
import { Recruitment1722000012000 } from "./migrations/1722000012000-Recruitment.js";
import { WorkerTemplates1722000013000 } from "./migrations/1722000013000-WorkerTemplates.js";
import { DomainOperatingConfiguration1722000014000 } from "./migrations/1722000014000-DomainOperatingConfiguration.js";
import { MarketingResearch1722000015000 } from "./migrations/1722000015000-MarketingResearch.js";
import { MarketingContent1722000016000 } from "./migrations/1722000016000-MarketingContent.js";
import { MediaInbox1722000017000 } from "./migrations/1722000017000-MediaInbox.js";
import { Scheduling1722000018000 } from "./migrations/1722000018000-Scheduling.js";
import { WorkerRemoteServers1722000019000 } from "./migrations/1722000019000-WorkerRemoteServers.js";
import { WorkerLanguages1722000020000 } from "./migrations/1722000020000-WorkerLanguages.js";
import { WorkerEnvironments1722000021000 } from "./migrations/1722000021000-WorkerEnvironments.js";

export function createDatabaseDataSource(config: DatabaseConfig): DataSource {
  return new DataSource({
    type: "postgres",
    url: config.url,
    synchronize: false,
    migrationsRun: false,
    migrationsTableName: "schema_migrations",
    migrationsTransactionMode: "all",
    migrations: [
      InitialWorkforceSchema1722000000000,
      DomainVersioning1722000001000,
      SkillDefinitions1722000002000,
      PermissionPolicies1722000003000,
      WorkspaceFiles1722000004000,
      TaskEngine1722000005000,
      TaskPlanning1722000006000,
      ApprovalRequests1722000007000,
      MemoryRetrieval1722000008000,
      Conversations1722000009000,
      KnowledgeBase1722000010000,
      AvatarRegistry1722000011000,
      Recruitment1722000012000,
      WorkerTemplates1722000013000,
      DomainOperatingConfiguration1722000014000,
      MarketingResearch1722000015000,
      MarketingContent1722000016000,
      MediaInbox1722000017000,
      Scheduling1722000018000,
      WorkerRemoteServers1722000019000,
      WorkerLanguages1722000020000,
      WorkerEnvironments1722000021000,
    ],
    logging: false,
    extra: { max: config.poolSize },
    invalidWhereValuesBehavior: {
      null: "throw",
      undefined: "throw",
    },
  });
}

export async function initializeDatabase(
  config: DatabaseConfig,
): Promise<DataSource> {
  const dataSource = createDatabaseDataSource(config);
  await dataSource.initialize();
  return dataSource;
}

export async function migrateDatabase(dataSource: DataSource): Promise<void> {
  if (!dataSource.isInitialized)
    throw new Error("Database must be initialized before migrations can run");
  await dataSource.runMigrations({ transaction: "all" });
}

export async function withTransaction<T>(
  dataSource: DataSource,
  operation: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  if (!dataSource.isInitialized)
    throw new Error(
      "Database must be initialized before a transaction can run",
    );
  return dataSource.transaction("READ COMMITTED", operation);
}
