import type { MigrationInterface, QueryRunner } from "typeorm";

export class TaskPlanning1722000006000 implements MigrationInterface {
  readonly name = "TaskPlanning1722000006000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE task_plan_status AS ENUM (
        'active', 'completed', 'failed', 'cancelled'
      );
      CREATE TYPE task_plan_step_status AS ENUM (
        'pending', 'in_progress', 'completed', 'failed', 'cancelled'
      );

      ALTER TABLE task_runs
        ADD CONSTRAINT task_runs_id_task_id_uq UNIQUE (id, task_id);

      CREATE TABLE task_plans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
        run_id UUID NOT NULL,
        summary TEXT NOT NULL CHECK (length(trim(summary)) > 0),
        status task_plan_status NOT NULL DEFAULT 'active',
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        completed_at TIMESTAMPTZ,
        CONSTRAINT task_plans_run_task_fk
          FOREIGN KEY (run_id, task_id)
          REFERENCES task_runs(id, task_id) ON DELETE RESTRICT,
        CONSTRAINT task_plans_run_id_uq UNIQUE (run_id)
      );
      CREATE INDEX task_plans_task_id_idx ON task_plans (task_id, created_at);
      CREATE INDEX task_plans_status_idx ON task_plans (status);

      CREATE TABLE task_plan_steps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        plan_id UUID NOT NULL REFERENCES task_plans(id) ON DELETE RESTRICT,
        position INTEGER NOT NULL CHECK (position > 0),
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        objective TEXT NOT NULL CHECK (length(trim(objective)) > 0),
        status task_plan_step_status NOT NULL DEFAULT 'pending',
        output JSONB,
        error JSONB CHECK (error IS NULL OR jsonb_typeof(error) = 'object'),
        started_at TIMESTAMPTZ,
        finished_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT task_plan_steps_position_uq UNIQUE (plan_id, position)
      );
      CREATE INDEX task_plan_steps_plan_status_idx
        ON task_plan_steps (plan_id, status, position);
      CREATE UNIQUE INDEX task_plan_steps_one_active_uq
        ON task_plan_steps (plan_id) WHERE status = 'in_progress';

      CREATE TRIGGER task_plans_set_updated_at BEFORE UPDATE ON task_plans
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER task_plan_steps_set_updated_at BEFORE UPDATE ON task_plan_steps
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS task_plan_steps;
      DROP TABLE IF EXISTS task_plans;
      ALTER TABLE task_runs DROP CONSTRAINT IF EXISTS task_runs_id_task_id_uq;
      DROP TYPE IF EXISTS task_plan_step_status;
      DROP TYPE IF EXISTS task_plan_status;
    `);
  }
}
