import type { MigrationInterface, QueryRunner } from "typeorm";

export class TaskEngine1722000005000 implements MigrationInterface {
  readonly name = "TaskEngine1722000005000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX tasks_idempotency_key_uq;
      CREATE UNIQUE INDEX tasks_worker_idempotency_key_uq
        ON tasks (worker_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL;

      ALTER TABLE task_runs
        ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
      CREATE UNIQUE INDEX task_runs_one_active_uq
        ON task_runs (task_id)
        WHERE status IN ('pending', 'running', 'waiting');
      CREATE TRIGGER task_runs_set_updated_at BEFORE UPDATE ON task_runs
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS task_runs_set_updated_at ON task_runs;
      DROP INDEX IF EXISTS task_runs_one_active_uq;
      ALTER TABLE task_runs DROP COLUMN IF EXISTS updated_at;
      DROP INDEX IF EXISTS tasks_worker_idempotency_key_uq;
      CREATE UNIQUE INDEX tasks_idempotency_key_uq
        ON tasks (idempotency_key) WHERE idempotency_key IS NOT NULL;
    `);
  }
}
