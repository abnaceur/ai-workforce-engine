import type { MigrationInterface, QueryRunner } from "typeorm";

export class WorkerRemoteServers1722000019000 implements MigrationInterface {
  readonly name = "WorkerRemoteServers1722000019000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE worker_remote_servers (
        worker_id UUID PRIMARY KEY REFERENCES workers(id) ON DELETE CASCADE,
        host TEXT CHECK(host IS NULL OR length(trim(host)) BETWEEN 2 AND 45),
        username TEXT CHECK(
          username IS NULL OR username ~ '^[A-Za-z_][A-Za-z0-9._-]{0,63}$'
        ),
        report_path TEXT CHECK(
          report_path IS NULL OR (
            length(report_path) BETWEEN 1 AND 2048
            AND left(report_path, 1) = '/'
            AND report_path !~ E'[\\n\\r]'
          )
        ),
        public_key TEXT NOT NULL CHECK(public_key ~ '^ssh-ed25519 [A-Za-z0-9+/=]+ 1122-worker-'),
        private_key_pem TEXT NOT NULL CHECK(private_key_pem ~ '^-----BEGIN PRIVATE KEY-----'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CHECK(
          (host IS NULL AND username IS NULL AND report_path IS NULL)
          OR (host IS NOT NULL AND username IS NOT NULL AND report_path IS NOT NULL)
        )
      );
      CREATE TRIGGER worker_remote_servers_set_updated_at BEFORE UPDATE
        ON worker_remote_servers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE IF EXISTS worker_remote_servers");
  }
}
