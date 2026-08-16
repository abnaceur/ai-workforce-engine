import type { MigrationInterface, QueryRunner } from "typeorm";

export class MarketingResearch1722000015000 implements MigrationInterface {
  readonly name = "MarketingResearch1722000015000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE marketing_research_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        task_id UUID REFERENCES tasks(id) ON DELETE RESTRICT,
        objective TEXT NOT NULL CHECK (length(trim(objective)) > 0),
        target_count INTEGER NOT NULL CHECK (target_count BETWEEN 1 AND 20),
        minimum_relevance NUMERIC(5,4) NOT NULL
          CHECK (minimum_relevance BETWEEN 0 AND 1),
        status TEXT NOT NULL CHECK (status IN ('completed')),
        reasoning_summary TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        completed_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX marketing_research_runs_worker_idx
        ON marketing_research_runs(worker_id, created_at DESC);
      CREATE INDEX marketing_research_runs_task_idx
        ON marketing_research_runs(task_id) WHERE task_id IS NOT NULL;

      CREATE TABLE marketing_research_sources (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES marketing_research_runs(id) ON DELETE RESTRICT,
        url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        excerpt TEXT NOT NULL CHECK (length(trim(excerpt)) > 0),
        published_at TIMESTAMPTZ,
        retrieved_at TIMESTAMPTZ NOT NULL,
        confidence NUMERIC(5,4) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
        content_hash TEXT NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (run_id, canonical_url),
        UNIQUE (run_id, content_hash)
      );

      CREATE TABLE marketing_research_opportunities (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id UUID NOT NULL REFERENCES marketing_research_runs(id) ON DELETE RESTRICT,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        mapping TEXT NOT NULL,
        relevance_score NUMERIC(5,4) NOT NULL CHECK (relevance_score BETWEEN 0 AND 1),
        opportunity_score NUMERIC(5,4) NOT NULL CHECK (opportunity_score BETWEEN 0 AND 1),
        reasoning_summary TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX marketing_research_opportunities_run_idx
        ON marketing_research_opportunities(run_id, opportunity_score DESC);

      CREATE TABLE marketing_opportunity_sources (
        opportunity_id UUID NOT NULL REFERENCES marketing_research_opportunities(id) ON DELETE RESTRICT,
        source_id UUID NOT NULL REFERENCES marketing_research_sources(id) ON DELETE RESTRICT,
        PRIMARY KEY (opportunity_id, source_id)
      );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS marketing_opportunity_sources;
      DROP TABLE IF EXISTS marketing_research_opportunities;
      DROP TABLE IF EXISTS marketing_research_sources;
      DROP TABLE IF EXISTS marketing_research_runs;
    `);
  }
}
