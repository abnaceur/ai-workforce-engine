import type { MigrationInterface, QueryRunner } from "typeorm";

export class MarketingContent1722000016000 implements MigrationInterface {
  readonly name = "MarketingContent1722000016000";
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE marketing_content_type AS ENUM
        ('text_post','image_post','short_video','long_form_video');
      CREATE TYPE marketing_content_stage AS ENUM
        ('idea','research','brief','draft','brand_validation','approval','publish','analytics');
      CREATE TABLE marketing_content_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        task_id UUID NOT NULL,
        run_id UUID NOT NULL,
        type marketing_content_type NOT NULL,
        title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
        stage marketing_content_stage NOT NULL DEFAULT 'idea',
        idea TEXT NOT NULL CHECK (length(trim(idea)) BETWEEN 1 AND 10000),
        research_run_id UUID REFERENCES marketing_research_runs(id) ON DELETE RESTRICT,
        brief TEXT,
        draft TEXT,
        brand_report JSONB,
        approval_id UUID REFERENCES approval_requests(id) ON DELETE RESTRICT,
        publication_receipt JSONB,
        analytics JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT marketing_content_task_worker_fk FOREIGN KEY (task_id,worker_id)
          REFERENCES tasks(id,worker_id) ON DELETE RESTRICT,
        CONSTRAINT marketing_content_run_task_fk FOREIGN KEY (run_id,task_id)
          REFERENCES task_runs(id,task_id) ON DELETE RESTRICT
      );
      CREATE INDEX marketing_content_worker_stage_idx
        ON marketing_content_items(worker_id,stage,created_at DESC);
      CREATE TABLE marketing_content_stage_history (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        content_id UUID NOT NULL REFERENCES marketing_content_items(id) ON DELETE RESTRICT,
        stage marketing_content_stage NOT NULL,
        detail JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX marketing_content_history_idx
        ON marketing_content_stage_history(content_id,created_at,id);
      CREATE TRIGGER marketing_content_set_updated_at BEFORE UPDATE
        ON marketing_content_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS marketing_content_stage_history;
      DROP TABLE IF EXISTS marketing_content_items;
      DROP TYPE IF EXISTS marketing_content_stage;
      DROP TYPE IF EXISTS marketing_content_type;
    `);
  }
}
