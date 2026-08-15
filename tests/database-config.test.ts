import {
  DatabaseConfigValidationError,
  loadDatabaseConfig,
} from "@1122/database";
import { describe, expect, it } from "vitest";

describe("database configuration", () => {
  it("loads a valid PostgreSQL URL and default pool size", () => {
    const config = loadDatabaseConfig({
      DATABASE_URL: "postgresql://worker:secret@localhost:5432/workforce",
    });

    expect(config).toEqual({
      url: "postgresql://worker:secret@localhost:5432/workforce",
      poolSize: 10,
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("accepts a bounded explicit pool size", () => {
    expect(
      loadDatabaseConfig({
        DATABASE_URL: "postgres://worker:secret@db/workforce",
        DATABASE_POOL_SIZE: "25",
      }).poolSize,
    ).toBe(25);
  });

  it("fails fast when DATABASE_URL is missing", () => {
    expect(() => loadDatabaseConfig({})).toThrow(DatabaseConfigValidationError);
  });

  it.each([
    "not-a-url",
    "mysql://worker:secret@localhost/workforce",
    "postgresql://localhost",
  ])("rejects invalid database URL %s", (url) => {
    expect(() => loadDatabaseConfig({ DATABASE_URL: url })).toThrow(
      DatabaseConfigValidationError,
    );
  });

  it.each(["0", "101", "1.5", "many"])(
    "rejects invalid pool size %s",
    (poolSize) => {
      expect(() =>
        loadDatabaseConfig({
          DATABASE_URL: "postgresql://localhost/workforce",
          DATABASE_POOL_SIZE: poolSize,
        }),
      ).toThrow(DatabaseConfigValidationError);
    },
  );

  it("never includes connection credentials in validation errors", () => {
    const credential = "do-not-log-this-password";

    try {
      loadDatabaseConfig({
        DATABASE_URL: `mysql://worker:${credential}@localhost/workforce`,
      });
      throw new Error("expected validation to fail");
    } catch (error) {
      expect(String(error)).not.toContain(credential);
    }
  });
});
