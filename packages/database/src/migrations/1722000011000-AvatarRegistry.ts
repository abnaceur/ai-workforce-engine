import type { MigrationInterface,QueryRunner } from "typeorm";
export class AvatarRegistry1722000011000 implements MigrationInterface{
  readonly name="AvatarRegistry1722000011000";
  async up(queryRunner:QueryRunner):Promise<void>{await queryRunner.query(`
    CREATE TABLE avatars(id TEXT PRIMARY KEY CHECK(id ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(id)<=100),name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 300),current_version TEXT NOT NULL CHECK(current_version ~ '^\\d+\\.\\d+(?:\\.\\d+)?$'),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),deleted_at TIMESTAMPTZ);
    CREATE TABLE avatar_versions(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),avatar_id TEXT NOT NULL REFERENCES avatars(id) ON DELETE RESTRICT,name TEXT NOT NULL,version TEXT NOT NULL CHECK(version ~ '^\\d+\\.\\d+(?:\\.\\d+)?$'),model_path TEXT NOT NULL CHECK(model_path LIKE '/avatars/%' AND position('..' in model_path)=0),license TEXT NOT NULL CHECK(length(trim(license))>0),capabilities JSONB NOT NULL CHECK(jsonb_typeof(capabilities)='object'),animations JSONB NOT NULL CHECK(jsonb_typeof(animations)='array'),face_support BOOLEAN NOT NULL,viseme_support BOOLEAN NOT NULL,manifest JSONB NOT NULL CHECK(jsonb_typeof(manifest)='object'),content_hash TEXT NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),CONSTRAINT avatar_versions_avatar_version_uq UNIQUE(avatar_id,version));
    CREATE INDEX avatar_versions_avatar_created_idx ON avatar_versions(avatar_id,created_at);
    ALTER TABLE workers ADD CONSTRAINT workers_avatar_fk FOREIGN KEY(avatar_id) REFERENCES avatars(id) ON DELETE RESTRICT;
    CREATE INDEX workers_avatar_id_idx ON workers(avatar_id) WHERE avatar_id IS NOT NULL;
    CREATE TRIGGER avatars_set_updated_at BEFORE UPDATE ON avatars FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  `);}
  async down(queryRunner:QueryRunner):Promise<void>{await queryRunner.query(`ALTER TABLE workers DROP CONSTRAINT IF EXISTS workers_avatar_fk;DROP INDEX IF EXISTS workers_avatar_id_idx;DROP TABLE IF EXISTS avatar_versions;DROP TABLE IF EXISTS avatars;`);}
}
