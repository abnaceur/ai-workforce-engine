import {
  AvatarVersionConflictError,
  MOUNIR_AVATAR_MANIFEST,
  PostgresAvatarAssetRegistry,
} from "@1122/avatar-registry";
import {
  initializeDatabase,
  migrateDatabase,
  seedSystemData,
  type DatabaseConfig,
} from "@1122/database";
import type { AvatarManifest } from "@1122/avatar-protocol";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestPostgres, stopTestPostgres } from "../support/postgres.js";

function researcher(version = "1.0", name = "Research Avatar"): AvatarManifest {
  return {
    ...MOUNIR_AVATAR_MANIFEST,
    id: "research-avatar",
    name,
    version,
    workerRole: "research",
    model: {
      path: "/avatars/research-avatar/model.glb",
      rig: "1122-humanoid-v1",
    },
    defaultOutfit: undefined,
  };
}

describe("avatar asset registry with PostgreSQL", () => {
  let containerName: string | undefined;
  let source: DataSource;
  let domainId: string;
  let registry: PostgresAvatarAssetRegistry;
  beforeAll(async () => {
    const postgres = await startTestPostgres();
    containerName = postgres.containerName;
    source = await initializeDatabase({
      url: postgres.connectionString,
      poolSize: 6,
    } satisfies DatabaseConfig);
    await migrateDatabase(source);
    domainId = (await seedSystemData(source)).digitalMarketingDomainId;
    registry = new PostgresAvatarAssetRegistry(source);
  }, 120_000);
  afterAll(async () => {
    if (source?.isInitialized) await source.destroy();
    await stopTestPostgres(containerName);
  });
  it("seeds Moneer and registers multiple immutable avatar versions", async () => {
    const mounir = await registry.get("mounir");
    expect(mounir).toMatchObject({
      id: "mounir",
      name: "Moneer",
      currentVersion: {
        version: "3.0.0",
        license: "MIT",
        faceSupport: true,
        visemeSupport: true,
      },
    });
    const first = await registry.register(researcher());
    await expect(registry.register(researcher())).resolves.toEqual(first);
    await expect(
      registry.register(researcher("1.0", "Mutated")),
    ).rejects.toBeInstanceOf(AvatarVersionConflictError);
    const next = await registry.register(researcher("1.1"));
    expect(next.currentVersion.version).toBe("1.1");
    await expect(registry.register(researcher("1.0"))).resolves.toMatchObject({
      currentVersion: { version: "1.1" },
    });
    const concurrent = await Promise.all([
      registry.register(researcher("1.2")),
      registry.register(researcher("1.2")),
    ]);
    expect(concurrent[0]).toEqual(concurrent[1]);
    expect((await registry.list()).map(({ id }) => id)).toEqual([
      "amara-africa",
      "emirati-man",
      "emirati-woman",
      "kai-1122",
      "layla-hijab",
      "maghreb-1122",
      "mei-1122",
      "mounir",
      "mrh-raouf",
      "research-avatar",
    ]);
    expect(
      (await registry.versions("research-avatar")).map(
        ({ version }) => version,
      ),
    ).toEqual(["1.0", "1.1", "1.2"]);
    await expect(
      registry.getVersion("research-avatar", "1.0"),
    ).resolves.toMatchObject({ name: "Research Avatar", version: "1.0" });
    await registry.register({ ...MOUNIR_AVATAR_MANIFEST, version: "3.1.0" });
    await seedSystemData(source);
    await expect(registry.get("mounir")).resolves.toMatchObject({
      currentVersion: { version: "3.1.0" },
    });
  });
  it("enforces real worker avatar references without coupling identities", async () => {
    await expect(
      source.query(
        "INSERT INTO workers(slug,name,role,domain_id,avatar_id,runtime_profile_id) VALUES('research-worker','Research Worker','Research',$1,'research-avatar','test')",
        [domainId],
      ),
    ).resolves.toBeDefined();
    await expect(
      source.query(
        "INSERT INTO workers(slug,name,role,domain_id,avatar_id,runtime_profile_id) VALUES('mounir-worker','Mounir Worker','Marketing',$1,'mounir','test')",
        [domainId],
      ),
    ).resolves.toBeDefined();
    await expect(
      source.query(
        "INSERT INTO workers(slug,name,role,domain_id,avatar_id,runtime_profile_id) VALUES('invalid-avatar','Invalid','Agent',$1,'missing-avatar','test')",
        [domainId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const rows = (await source.query(
      "SELECT slug,avatar_id FROM workers WHERE slug IN ('research-worker','mounir-worker') ORDER BY slug",
    )) as Array<{ slug: string; avatar_id: string }>;
    expect(rows).toEqual([
      { slug: "mounir-worker", avatar_id: "mounir" },
      { slug: "research-worker", avatar_id: "research-avatar" },
    ]);
  });
});
