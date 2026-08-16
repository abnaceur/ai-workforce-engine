import type { MigrationInterface, QueryRunner } from "typeorm";

export class DomainOperatingConfiguration1722000014000 implements MigrationInterface {
  readonly name = "DomainOperatingConfiguration1722000014000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE domains
        ADD COLUMN responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN targets JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD CONSTRAINT domains_responsibilities_array_ck
          CHECK (jsonb_typeof(responsibilities) = 'array'),
        ADD CONSTRAINT domains_targets_array_ck
          CHECK (jsonb_typeof(targets) = 'array');
      ALTER TABLE domain_versions
        ADD COLUMN responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN targets JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD CONSTRAINT domain_versions_responsibilities_array_ck
          CHECK (jsonb_typeof(responsibilities) = 'array'),
        ADD CONSTRAINT domain_versions_targets_array_ck
          CHECK (jsonb_typeof(targets) = 'array');
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE domain_versions
        DROP COLUMN IF EXISTS targets,
        DROP COLUMN IF EXISTS responsibilities;
      ALTER TABLE domains
        DROP COLUMN IF EXISTS targets,
        DROP COLUMN IF EXISTS responsibilities;
    `);
  }
}
