import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

describe("development ecosystem launcher", () => {
  it("exposes safe lifecycle commands without starting services", () => {
    const help = execFileSync("bash", ["scripts/dev.sh", "help"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(help).toContain("start   Set up infrastructure");
    expect(help).toContain("setup   Install/build");
    expect(help).toContain("stop    Stop a running launcher");
    expect(help).toContain("status  Show application ports");
    expect(help).toContain("logs    Follow retained application logs");
  });

  it("defines isolated persistent PostgreSQL and Redis infrastructure", () => {
    const compose = readFileSync(
      resolve(root, "docker/dev/compose.yml"),
      "utf8",
    );
    expect(compose).toContain("postgres:16-alpine");
    expect(compose).toContain("redis:7-alpine");
    expect(compose).toContain("127.0.0.1:${DEV_POSTGRES_PORT:-15432}:5432");
    expect(compose).toContain("127.0.0.1:${DEV_REDIS_PORT:-16379}:6379");
    expect(compose).toContain("pg_isready");
    expect(compose).toContain("redis-cli");
    expect(compose).toContain('"--node-ip", "127.0.0.1"');
    expect(compose).toContain('"127.0.0.1:7881:7881"');
    expect(compose).toContain('"127.0.0.1:7882:7882/udp"');
    expect(compose).not.toContain("17882:7882/udp");
  });

  it("registers the launcher lifecycle in the root package", () => {
    const packageJson = JSON.parse(
      readFileSync(resolve(root, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts).toMatchObject({
      dev: "bash scripts/dev.sh",
      "dev:setup": "bash scripts/dev.sh setup",
      "dev:stop": "bash scripts/dev.sh stop",
      "dev:status": "bash scripts/dev.sh status",
      "dev:logs": "bash scripts/dev.sh logs",
      "worker:prepare:mounir":
        "node scripts/prepare-digital-marketing-worker.mjs",
    });
  });

  it("prepares the Mounir worker through the live API and isolated workstation", () => {
    const source = readFileSync(
      resolve(root, "scripts/prepare-digital-marketing-worker.mjs"),
      "utf8",
    );
    expect(source).toContain('const slug = "1122-digital-marketing-agent"');
    expect(source).toContain('avatarId: "mounir"');
    expect(source).toContain("/recruitment/readiness");
    expect(source).toContain("/recruitment/hire");
    expect(source).toContain("/updates");
    expect(source).toContain("ensureWorkstation");
  });
});
