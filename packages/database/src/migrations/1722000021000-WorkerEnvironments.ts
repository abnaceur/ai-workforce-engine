import type { MigrationInterface, QueryRunner } from "typeorm";

export class WorkerEnvironments1722000021000 implements MigrationInterface {
  name = "WorkerEnvironments1722000021000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workers
      ADD COLUMN environment_id TEXT NOT NULL DEFAULT 'workspace-1122'
      CONSTRAINT workers_environment_id_check
      CHECK (environment_id IN ('studio', 'workspace-1122'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE workers DROP COLUMN environment_id`);
  }
}
