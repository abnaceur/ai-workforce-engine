import type { MigrationInterface, QueryRunner } from "typeorm";

export class Conversations1722000009000 implements MigrationInterface {
  readonly name = "Conversations1722000009000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE conversation_status AS ENUM ('active', 'archived');
      CREATE TYPE conversation_participant_type AS ENUM ('operator', 'worker', 'system');
      CREATE TYPE conversation_message_role AS ENUM ('user', 'assistant', 'system', 'tool');
      CREATE TYPE conversation_tool_call_status AS ENUM (
        'started', 'completed', 'failed', 'cancelled'
      );

      CREATE TABLE conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        related_task_id UUID,
        title TEXT CHECK (title IS NULL OR length(trim(title)) BETWEEN 1 AND 500),
        status conversation_status NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        archived_at TIMESTAMPTZ,
        CONSTRAINT conversations_id_worker_uq UNIQUE (id, worker_id),
        CONSTRAINT conversations_task_worker_fk
          FOREIGN KEY (related_task_id, worker_id)
          REFERENCES tasks(id, worker_id) ON DELETE RESTRICT
      );
      CREATE INDEX conversations_worker_updated_idx
        ON conversations (worker_id, updated_at DESC);
      CREATE INDEX conversations_task_idx ON conversations (related_task_id)
        WHERE related_task_id IS NOT NULL;

      CREATE TABLE conversation_participants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
        type conversation_participant_type NOT NULL,
        participant_id TEXT NOT NULL CHECK (length(trim(participant_id)) BETWEEN 1 AND 200),
        display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 300),
        joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        left_at TIMESTAMPTZ,
        CONSTRAINT conversation_participants_identity_uq
          UNIQUE (conversation_id, type, participant_id),
        CONSTRAINT conversation_participants_id_conversation_uq
          UNIQUE (id, conversation_id)
      );
      CREATE INDEX conversation_participants_conversation_idx
        ON conversation_participants (conversation_id, joined_at);

      CREATE TABLE conversation_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL,
        worker_id UUID NOT NULL,
        author_participant_id UUID NOT NULL,
        role conversation_message_role NOT NULL,
        content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 100000),
        related_task_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT conversation_messages_id_conversation_uq
          UNIQUE (id, conversation_id),
        CONSTRAINT conversation_messages_conversation_worker_fk
          FOREIGN KEY (conversation_id, worker_id)
          REFERENCES conversations(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_messages_author_fk
          FOREIGN KEY (author_participant_id, conversation_id)
          REFERENCES conversation_participants(id, conversation_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_messages_task_worker_fk
          FOREIGN KEY (related_task_id, worker_id)
          REFERENCES tasks(id, worker_id) ON DELETE RESTRICT
      );
      CREATE INDEX conversation_messages_order_idx
        ON conversation_messages (conversation_id, created_at, id);

      CREATE TABLE conversation_tool_calls (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL,
        worker_id UUID NOT NULL,
        message_id UUID NOT NULL,
        task_id UUID,
        run_id UUID,
        tool_name TEXT NOT NULL CHECK (
          tool_name ~ '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$'
        ),
        external_call_id TEXT NOT NULL CHECK (length(trim(external_call_id)) BETWEEN 1 AND 200),
        status conversation_tool_call_status NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at TIMESTAMPTZ,
        CONSTRAINT conversation_tool_calls_run_task_fk
          FOREIGN KEY (run_id, task_id)
          REFERENCES task_runs(id, task_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_tool_calls_conversation_worker_fk
          FOREIGN KEY (conversation_id, worker_id)
          REFERENCES conversations(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_tool_calls_message_fk
          FOREIGN KEY (message_id, conversation_id)
          REFERENCES conversation_messages(id, conversation_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_tool_calls_task_worker_fk
          FOREIGN KEY (task_id, worker_id)
          REFERENCES tasks(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_tool_calls_external_uq
          UNIQUE (conversation_id, external_call_id)
      );
      CREATE INDEX conversation_tool_calls_message_idx
        ON conversation_tool_calls (message_id, created_at);

      ALTER TABLE workspace_files
        ADD CONSTRAINT workspace_files_id_worker_uq UNIQUE (id, worker_id);

      CREATE TABLE conversation_attachments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id UUID NOT NULL,
        worker_id UUID NOT NULL,
        message_id UUID NOT NULL,
        workspace_file_id UUID NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT conversation_attachments_conversation_worker_fk
          FOREIGN KEY (conversation_id, worker_id)
          REFERENCES conversations(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_attachments_message_fk
          FOREIGN KEY (message_id, conversation_id)
          REFERENCES conversation_messages(id, conversation_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_attachments_file_worker_fk
          FOREIGN KEY (workspace_file_id, worker_id)
          REFERENCES workspace_files(id, worker_id) ON DELETE RESTRICT,
        CONSTRAINT conversation_attachments_file_uq
          UNIQUE (message_id, workspace_file_id)
      );
      CREATE INDEX conversation_attachments_message_idx
        ON conversation_attachments (message_id, created_at);

      CREATE TRIGGER conversations_set_updated_at BEFORE UPDATE ON conversations
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS conversation_attachments;
      DROP TABLE IF EXISTS conversation_tool_calls;
      DROP TABLE IF EXISTS conversation_messages;
      DROP TABLE IF EXISTS conversation_participants;
      DROP TABLE IF EXISTS conversations;
      ALTER TABLE workspace_files
        DROP CONSTRAINT IF EXISTS workspace_files_id_worker_uq;
      DROP TYPE IF EXISTS conversation_tool_call_status;
      DROP TYPE IF EXISTS conversation_message_role;
      DROP TYPE IF EXISTS conversation_participant_type;
      DROP TYPE IF EXISTS conversation_status;
    `);
  }
}
