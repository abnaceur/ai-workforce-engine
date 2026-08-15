import type { MigrationInterface, QueryRunner } from "typeorm";

export class SkillDefinitions1722000002000 implements MigrationInterface {
  readonly name = "SkillDefinitions1722000002000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE skills
        ADD COLUMN content_hash TEXT,
        ADD COLUMN definition JSONB;

      UPDATE skills
      SET
        content_hash = repeat('0', 64),
        definition = jsonb_build_object(
          'slug', slug,
          'name', name,
          'version', version,
          'description', description,
          'purpose', description,
          'inputs', '[]'::jsonb,
          'outputs', '[]'::jsonb,
          'constraints', '[]'::jsonb,
          'allowedTools', allowed_tools,
          'validation', '[]'::jsonb,
          'failureHandling', '[]'::jsonb
        );

      ALTER TABLE skills
        ALTER COLUMN content_hash SET NOT NULL,
        ALTER COLUMN definition SET NOT NULL,
        ADD CONSTRAINT skills_content_hash_format
          CHECK (content_hash ~ '^[a-f0-9]{64}$'),
        ADD CONSTRAINT skills_definition_object
          CHECK (jsonb_typeof(definition) = 'object');
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE skills
        DROP CONSTRAINT IF EXISTS skills_content_hash_format,
        DROP CONSTRAINT IF EXISTS skills_definition_object,
        DROP COLUMN IF EXISTS content_hash,
        DROP COLUMN IF EXISTS definition;
    `);
  }
}
