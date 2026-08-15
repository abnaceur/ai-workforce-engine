import type { MigrationInterface, QueryRunner } from "typeorm";

export class ApprovalRequests1722000007000 implements MigrationInterface {
  readonly name = "ApprovalRequests1722000007000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE approval_status AS ENUM (
        'approval_required', 'approved', 'rejected', 'expired'
      );

      CREATE TABLE approval_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL,
        task_id UUID NOT NULL,
        run_id UUID NOT NULL,
        action TEXT NOT NULL CHECK (
          action ~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$'
        ),
        resource_type TEXT NOT NULL CHECK (
          resource_type ~ '^[a-z][a-z0-9_-]{0,99}$'
        ),
        resource_id TEXT CHECK (
          resource_id IS NULL OR (length(trim(resource_id)) BETWEEN 1 AND 500)
        ),
        reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
        request_summary JSONB NOT NULL DEFAULT '{}'::jsonb
          CHECK (jsonb_typeof(request_summary) = 'object'),
        status approval_status NOT NULL DEFAULT 'approval_required',
        expires_at TIMESTAMPTZ NOT NULL,
        resolved_at TIMESTAMPTZ,
        resolved_by TEXT CHECK (
          resolved_by IS NULL OR (length(trim(resolved_by)) BETWEEN 1 AND 200)
        ),
        resolution_note TEXT CHECK (
          resolution_note IS NULL OR length(resolution_note) <= 2000
        ),
        consumed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT approval_requests_task_worker_fk
          FOREIGN KEY (task_id, worker_id)
          REFERENCES tasks(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT approval_requests_run_task_fk
          FOREIGN KEY (run_id, task_id)
          REFERENCES task_runs(id, task_id) ON DELETE RESTRICT,
        CONSTRAINT approval_requests_resolution_ck CHECK (
          (status = 'approval_required' AND resolved_at IS NULL AND resolved_by IS NULL)
          OR (status IN ('approved', 'rejected') AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL)
          OR (status = 'expired' AND resolved_at IS NOT NULL)
        ),
        CONSTRAINT approval_requests_consumption_ck CHECK (
          consumed_at IS NULL OR status = 'approved'
        ),
        CONSTRAINT approval_requests_expiry_ck CHECK (expires_at > created_at)
      );
      CREATE UNIQUE INDEX approval_requests_one_pending_run_uq
        ON approval_requests (run_id) WHERE status = 'approval_required';
      CREATE INDEX approval_requests_worker_status_idx
        ON approval_requests (worker_id, status, created_at DESC);
      CREATE INDEX approval_requests_task_idx
        ON approval_requests (task_id, created_at);
      CREATE INDEX approval_requests_expiry_idx
        ON approval_requests (expires_at) WHERE status = 'approval_required';

      CREATE TRIGGER approval_requests_set_updated_at
        BEFORE UPDATE ON approval_requests
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS approval_requests;
      DROP TYPE IF EXISTS approval_status;
    `);
  }
}
