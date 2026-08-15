import type { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeBase1722000010000 implements MigrationInterface {
  readonly name="KnowledgeBase1722000010000";
  async up(queryRunner:QueryRunner):Promise<void>{await queryRunner.query(`
    CREATE TYPE knowledge_source_kind AS ENUM ('inline','workspace_file');
    CREATE TABLE knowledge_resources (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
      slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(slug)<=100), title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
      version INTEGER NOT NULL CHECK (version>0), source_kind knowledge_source_kind NOT NULL, workspace_file_id UUID,
      media_type TEXT NOT NULL, content_hash TEXT NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'), definition_hash TEXT NOT NULL CHECK (definition_hash ~ '^[a-f0-9]{64}$'),
      tags TEXT[] NOT NULL DEFAULT '{}', metadata JSONB NOT NULL DEFAULT '{}', chunk_count INTEGER NOT NULL CHECK (chunk_count>0), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), deleted_at TIMESTAMPTZ,
      CONSTRAINT knowledge_resources_worker_slug_version_uq UNIQUE(worker_id,slug,version), CONSTRAINT knowledge_resources_id_worker_uq UNIQUE(id,worker_id),
      CONSTRAINT knowledge_resources_workspace_worker_fk FOREIGN KEY(workspace_file_id,worker_id) REFERENCES workspace_files(id,worker_id) ON DELETE RESTRICT,
      CONSTRAINT knowledge_resources_source_ck CHECK ((source_kind='inline' AND workspace_file_id IS NULL) OR (source_kind='workspace_file' AND workspace_file_id IS NOT NULL)),
      CONSTRAINT knowledge_resources_metadata_ck CHECK (jsonb_typeof(metadata)='object')
    );
    CREATE INDEX knowledge_resources_worker_slug_idx ON knowledge_resources(worker_id,slug,version DESC);
    CREATE INDEX knowledge_resources_tags_idx ON knowledge_resources USING GIN(tags);
    CREATE TABLE knowledge_chunks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), resource_id UUID NOT NULL, worker_id UUID NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal>=0),
      content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 10000), content_hash TEXT NOT NULL CHECK(content_hash ~ '^[a-f0-9]{64}$'), character_count INTEGER NOT NULL CHECK(character_count=length(content)),
      CONSTRAINT knowledge_chunks_resource_worker_fk FOREIGN KEY(resource_id,worker_id) REFERENCES knowledge_resources(id,worker_id) ON DELETE RESTRICT,
      CONSTRAINT knowledge_chunks_resource_ordinal_uq UNIQUE(resource_id,ordinal)
    );
    CREATE INDEX knowledge_chunks_search_idx ON knowledge_chunks USING GIN(to_tsvector('simple',content));
  `);}
  async down(queryRunner:QueryRunner):Promise<void>{await queryRunner.query(`DROP TABLE IF EXISTS knowledge_chunks;DROP TABLE IF EXISTS knowledge_resources;DROP TYPE IF EXISTS knowledge_source_kind;`);}
}
