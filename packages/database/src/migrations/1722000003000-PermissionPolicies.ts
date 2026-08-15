import type { MigrationInterface, QueryRunner } from "typeorm";

export class PermissionPolicies1722000003000 implements MigrationInterface {
  readonly name = "PermissionPolicies1722000003000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tools DROP CONSTRAINT tools_slug_check;
      ALTER TABLE tools ADD CONSTRAINT tools_slug_check CHECK (
        slug ~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
      );

      CREATE TYPE permission_scope AS ENUM ('platform', 'domain', 'worker', 'task');
      CREATE TYPE permission_effect AS ENUM ('allow', 'deny');

      CREATE TABLE permission_policies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        scope permission_scope NOT NULL,
        scope_id TEXT,
        permission TEXT NOT NULL CHECK (
          permission ~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$'
        ),
        effect permission_effect NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CHECK (
          (scope = 'platform' AND scope_id IS NULL) OR
          (scope <> 'platform' AND length(trim(scope_id)) > 0)
        ),
        UNIQUE NULLS NOT DISTINCT (scope, scope_id, permission)
      );
      CREATE INDEX permission_policies_lookup_idx
        ON permission_policies (scope, scope_id, permission);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS permission_policies;
      DROP TYPE IF EXISTS permission_effect;
      DROP TYPE IF EXISTS permission_scope;
      ALTER TABLE tools DROP CONSTRAINT tools_slug_check;
      ALTER TABLE tools ADD CONSTRAINT tools_slug_check CHECK (
        slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
      );
    `);
  }
}
