import type { MigrationInterface, QueryRunner } from "typeorm";

export class DomainVersioning1722000001000 implements MigrationInterface {
  readonly name = "DomainVersioning1722000001000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE domains
        ADD COLUMN default_skill_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN default_tool_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD CONSTRAINT domains_default_skill_ids_array
          CHECK (jsonb_typeof(default_skill_ids) = 'array'),
        ADD CONSTRAINT domains_default_tool_ids_array
          CHECK (jsonb_typeof(default_tool_ids) = 'array');

      CREATE TABLE domain_versions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE RESTRICT,
        version INTEGER NOT NULL CHECK (version > 0),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        description TEXT NOT NULL,
        objectives JSONB NOT NULL CHECK (jsonb_typeof(objectives) = 'array'),
        constraints JSONB NOT NULL CHECK (jsonb_typeof(constraints) = 'array'),
        policies JSONB NOT NULL CHECK (jsonb_typeof(policies) = 'array'),
        default_skill_ids JSONB NOT NULL CHECK (jsonb_typeof(default_skill_ids) = 'array'),
        default_tool_ids JSONB NOT NULL CHECK (jsonb_typeof(default_tool_ids) = 'array'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (domain_id, version)
      );
      CREATE INDEX domain_versions_domain_created_idx
        ON domain_versions (domain_id, created_at);

      INSERT INTO domain_versions (
        domain_id, version, slug, name, description, objectives, constraints,
        policies, default_skill_ids, default_tool_ids, created_at
      )
      SELECT
        id, version, slug, name, description, objectives, constraints,
        policies, default_skill_ids, default_tool_ids, updated_at
      FROM domains;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS domain_versions;
      ALTER TABLE domains
        DROP CONSTRAINT IF EXISTS domains_default_skill_ids_array,
        DROP CONSTRAINT IF EXISTS domains_default_tool_ids_array,
        DROP COLUMN IF EXISTS default_skill_ids,
        DROP COLUMN IF EXISTS default_tool_ids;
    `);
  }
}
