import type { MigrationInterface, QueryRunner } from "typeorm";

export class WorkerLanguages1722000020000 implements MigrationInterface {
  readonly name = "WorkerLanguages1722000020000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workers
      ADD COLUMN language_code TEXT NOT NULL DEFAULT 'en'
      CHECK (language_code IN ('en', 'ar', 'ar-AE'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("ALTER TABLE workers DROP COLUMN language_code");
  }
}
