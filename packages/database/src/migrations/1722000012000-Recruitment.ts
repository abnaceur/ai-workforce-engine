import type { MigrationInterface, QueryRunner } from "typeorm";

export class Recruitment1722000012000 implements MigrationInterface {
  readonly name = "Recruitment1722000012000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE recruitment_status AS ENUM (
        'draft', 'readiness_failed', 'ready_to_hire', 'hired'
      );
      CREATE TYPE readiness_check_status AS ENUM ('passed', 'failed');

      CREATE TABLE worker_recruitments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL UNIQUE REFERENCES workers(id) ON DELETE RESTRICT,
        job_description TEXT NOT NULL CHECK (length(trim(job_description)) > 0),
        template_id TEXT,
        worker_profile_id TEXT,
        status recruitment_status NOT NULL DEFAULT 'draft',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        hired_at TIMESTAMPTZ
      );
      CREATE INDEX worker_recruitments_status_idx
        ON worker_recruitments(status, updated_at);

      CREATE TABLE worker_readiness_checks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        recruitment_id UUID NOT NULL REFERENCES worker_recruitments(id) ON DELETE CASCADE,
        name TEXT NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]*$'),
        status readiness_check_status NOT NULL,
        message TEXT NOT NULL CHECK (length(trim(message)) > 0),
        checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (recruitment_id, name)
      );
      CREATE INDEX worker_readiness_checks_recruitment_idx
        ON worker_readiness_checks(recruitment_id, checked_at);

      CREATE TRIGGER worker_recruitments_set_updated_at
        BEFORE UPDATE ON worker_recruitments
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS worker_readiness_checks;
      DROP TABLE IF EXISTS worker_recruitments;
      DROP TYPE IF EXISTS readiness_check_status;
      DROP TYPE IF EXISTS recruitment_status;
    `);
  }
}
