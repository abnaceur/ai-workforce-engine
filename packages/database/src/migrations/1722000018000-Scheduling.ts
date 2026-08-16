import type { MigrationInterface, QueryRunner } from "typeorm";

export class Scheduling1722000018000 implements MigrationInterface {
  readonly name = "Scheduling1722000018000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE worker_schedules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
        cron_expression TEXT NOT NULL CHECK(length(trim(cron_expression)) BETWEEN 1 AND 200),
        timezone TEXT NOT NULL CHECK(length(trim(timezone)) BETWEEN 1 AND 100),
        enabled BOOLEAN NOT NULL DEFAULT true,
        task_title TEXT NOT NULL CHECK(length(trim(task_title)) BETWEEN 1 AND 500),
        task_objective TEXT NOT NULL CHECK(length(trim(task_objective)) BETWEEN 1 AND 20000),
        task_input JSONB,
        priority SMALLINT NOT NULL DEFAULT 50 CHECK(priority BETWEEN 0 AND 100),
        next_run_at TIMESTAMPTZ,
        last_run_at TIMESTAMPTZ,
        last_task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
        last_status TEXT CHECK(last_status IN('task_created','failed')),
        failure TEXT,
        version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ,
        CHECK((enabled=false) OR next_run_at IS NOT NULL)
      );
      CREATE UNIQUE INDEX worker_schedules_name_uq
        ON worker_schedules(worker_id,lower(name)) WHERE deleted_at IS NULL;
      CREATE INDEX worker_schedules_due_idx
        ON worker_schedules(next_run_at,id)
        WHERE enabled=true AND deleted_at IS NULL;
      CREATE TRIGGER worker_schedules_set_updated_at BEFORE UPDATE
        ON worker_schedules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

      CREATE TABLE schedule_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        schedule_id UUID NOT NULL REFERENCES worker_schedules(id) ON DELETE RESTRICT,
        scheduled_for TIMESTAMPTZ NOT NULL,
        status TEXT NOT NULL DEFAULT 'running'
          CHECK(status IN('running','task_created','failed')),
        task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
        attempt INTEGER NOT NULL DEFAULT 1 CHECK(attempt BETWEEN 1 AND 100),
        lease_until TIMESTAMPTZ,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        completed_at TIMESTAMPTZ,
        UNIQUE(schedule_id,scheduled_for),
        CHECK((status='running' AND lease_until IS NOT NULL AND completed_at IS NULL)
           OR (status<>'running' AND lease_until IS NULL AND completed_at IS NOT NULL))
      );
      CREATE INDEX schedule_runs_recovery_idx
        ON schedule_runs(lease_until,id) WHERE status='running';
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS schedule_runs;
      DROP TABLE IF EXISTS worker_schedules;
    `);
  }
}
