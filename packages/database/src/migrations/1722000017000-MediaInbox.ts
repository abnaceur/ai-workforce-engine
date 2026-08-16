import type { MigrationInterface, QueryRunner } from "typeorm";
export class MediaInbox1722000017000 implements MigrationInterface {
  readonly name = "MediaInbox1722000017000";
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
    CREATE TABLE media_inbox_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
      workstation_id UUID NOT NULL REFERENCES workstations(id) ON DELETE RESTRICT,
      path TEXT NOT NULL, sha256 TEXT NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
      probe JSONB NOT NULL CHECK(jsonb_typeof(probe)='object'),
      transcript JSONB, status TEXT NOT NULL DEFAULT 'detected' CHECK(status IN('detected','processing','approval_required','failed')),
      error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE(worker_id,sha256), UNIQUE(worker_id,path)
    );
    CREATE INDEX media_inbox_worker_status_idx ON media_inbox_items(worker_id,status,created_at);
    CREATE TABLE media_short_outputs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), media_item_id UUID NOT NULL REFERENCES media_inbox_items(id) ON DELETE RESTRICT,
      path TEXT NOT NULL, start_ms INTEGER NOT NULL CHECK(start_ms>=0), end_ms INTEGER NOT NULL CHECK(end_ms>start_ms),
      title TEXT NOT NULL, caption TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(media_item_id,path)
    );
    CREATE TRIGGER media_inbox_set_updated_at BEFORE UPDATE ON media_inbox_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS media_short_outputs;DROP TABLE IF EXISTS media_inbox_items;`,
    );
  }
}
