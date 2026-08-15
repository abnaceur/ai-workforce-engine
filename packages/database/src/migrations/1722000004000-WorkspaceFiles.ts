import type { MigrationInterface, QueryRunner } from "typeorm";

export class WorkspaceFiles1722000004000 implements MigrationInterface {
  readonly name = "WorkspaceFiles1722000004000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tasks
        ADD CONSTRAINT tasks_id_worker_id_uq UNIQUE (id, worker_id);

      CREATE TABLE workspace_files (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        task_id UUID,
        path TEXT NOT NULL CHECK (
          path LIKE '/workspace/%'
          AND path !~ '(^|/)[.]{1,2}(/|$)'
          AND path !~ '[[:cntrl:]]'
          AND right(path, 1) <> '/'
        ),
        creator_type TEXT NOT NULL CHECK (
          creator_type IN ('operator', 'worker', 'tool', 'system', 'external')
        ),
        creator_id TEXT NOT NULL CHECK (length(trim(creator_id)) > 0),
        source TEXT NOT NULL CHECK (length(trim(source)) > 0),
        media_type TEXT NOT NULL CHECK (
          media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$'
        ),
        size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ,
        CONSTRAINT workspace_files_task_worker_fk
          FOREIGN KEY (task_id, worker_id)
          REFERENCES tasks(id, worker_id) ON DELETE RESTRICT
      );

      CREATE UNIQUE INDEX workspace_files_worker_path_uq
        ON workspace_files (worker_id, path) WHERE deleted_at IS NULL;
      CREATE INDEX workspace_files_worker_created_idx
        ON workspace_files (worker_id, created_at DESC) WHERE deleted_at IS NULL;
      CREATE INDEX workspace_files_task_id_idx
        ON workspace_files (task_id) WHERE task_id IS NOT NULL;
      CREATE INDEX workspace_files_media_type_idx
        ON workspace_files (media_type) WHERE deleted_at IS NULL;

      CREATE TRIGGER workspace_files_set_updated_at BEFORE UPDATE ON workspace_files
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS workspace_files;
      ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_id_worker_id_uq;
    `);
  }
}
