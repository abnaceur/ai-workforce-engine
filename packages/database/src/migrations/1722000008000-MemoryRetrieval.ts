import type { MigrationInterface, QueryRunner } from "typeorm";

export class MemoryRetrieval1722000008000 implements MigrationInterface {
  readonly name = "MemoryRetrieval1722000008000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE memory_entries
        DROP CONSTRAINT memory_entries_task_id_fkey;
      ALTER TABLE memory_entries
        ADD CONSTRAINT memory_entries_task_worker_fk
        FOREIGN KEY (task_id, worker_id)
        REFERENCES tasks(id, worker_id) ON DELETE RESTRICT;
      CREATE INDEX memory_entries_content_fts_idx
        ON memory_entries USING GIN (to_tsvector('simple', content))
        WHERE deleted_at IS NULL;
      CREATE INDEX memory_entries_worker_importance_idx
        ON memory_entries (worker_id, importance DESC, created_at DESC)
        WHERE deleted_at IS NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS memory_entries_worker_importance_idx;
      DROP INDEX IF EXISTS memory_entries_content_fts_idx;
      ALTER TABLE memory_entries
        DROP CONSTRAINT IF EXISTS memory_entries_task_worker_fk;
      ALTER TABLE memory_entries
        ADD CONSTRAINT memory_entries_task_id_fkey
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL;
    `);
  }
}
