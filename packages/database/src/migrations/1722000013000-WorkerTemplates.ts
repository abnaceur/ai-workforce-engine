import type { MigrationInterface, QueryRunner } from "typeorm";

export class WorkerTemplates1722000013000 implements MigrationInterface {
  readonly name = "WorkerTemplates1722000013000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE worker_templates (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        description TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL CHECK (length(trim(role)) > 0),
        domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE RESTRICT,
        avatar_id TEXT REFERENCES avatars(id) ON DELETE RESTRICT,
        voice_id TEXT,
        runtime_profile_id TEXT NOT NULL,
        workstation_profile_id TEXT,
        default_skill_ids JSONB NOT NULL DEFAULT '[]'::jsonb
          CHECK (jsonb_typeof(default_skill_ids) = 'array'),
        default_tools JSONB NOT NULL DEFAULT '[]'::jsonb
          CHECK (jsonb_typeof(default_tools) = 'array'),
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX worker_templates_active_slug_uq
        ON worker_templates(slug) WHERE deleted_at IS NULL;
      CREATE INDEX worker_templates_domain_idx
        ON worker_templates(domain_id) WHERE deleted_at IS NULL;

      CREATE TABLE worker_template_versions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        template_id UUID NOT NULL REFERENCES worker_templates(id) ON DELETE RESTRICT,
        version INTEGER NOT NULL CHECK (version > 0),
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        role TEXT NOT NULL,
        domain_id UUID NOT NULL,
        avatar_id TEXT,
        voice_id TEXT,
        runtime_profile_id TEXT NOT NULL,
        workstation_profile_id TEXT,
        default_skill_ids JSONB NOT NULL,
        default_tools JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (template_id, version)
      );
      CREATE INDEX worker_template_versions_template_idx
        ON worker_template_versions(template_id, version);
      CREATE TRIGGER worker_templates_set_updated_at
        BEFORE UPDATE ON worker_templates
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS worker_template_versions;
      DROP TABLE IF EXISTS worker_templates;
    `);
  }
}
