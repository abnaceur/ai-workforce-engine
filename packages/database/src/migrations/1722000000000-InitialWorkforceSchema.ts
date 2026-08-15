import type { MigrationInterface, QueryRunner } from "typeorm";

export class InitialWorkforceSchema1722000000000 implements MigrationInterface {
  readonly name = "InitialWorkforceSchema1722000000000";

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE worker_status AS ENUM (
        'draft', 'provisioning', 'ready', 'idle', 'working', 'waiting',
        'meeting', 'paused', 'error', 'offline'
      );
      CREATE TYPE task_status AS ENUM (
        'queued', 'running', 'waiting', 'completed', 'failed', 'cancelled'
      );
      CREATE TYPE task_run_status AS ENUM (
        'pending', 'running', 'waiting', 'completed', 'failed', 'cancelled'
      );
      CREATE TYPE workstation_status AS ENUM (
        'provisioning', 'ready', 'running', 'stopped', 'error', 'destroyed'
      );
      CREATE TYPE meeting_status AS ENUM (
        'scheduled', 'preparing', 'joining', 'active', 'left', 'failed', 'cancelled'
      );
      CREATE TYPE memory_class AS ENUM (
        'working', 'episodic', 'semantic', 'worker_profile', 'domain_knowledge'
      );
      CREATE TYPE audit_result AS ENUM ('success', 'failure', 'denied');

      CREATE TABLE domains (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        description TEXT NOT NULL DEFAULT '',
        objectives JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(objectives) = 'array'),
        constraints JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(constraints) = 'array'),
        policies JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(policies) = 'array'),
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX domains_active_slug_uq ON domains (slug) WHERE deleted_at IS NULL;
      CREATE INDEX domains_name_idx ON domains (name);

      CREATE TABLE skills (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        description TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        definition_path TEXT NOT NULL,
        allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(allowed_tools) = 'array'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX skills_active_slug_version_uq ON skills (slug, version) WHERE deleted_at IS NULL;

      CREATE TABLE tools (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        description TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        permissions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(permissions) = 'array'),
        input_schema JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(input_schema) = 'object'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX tools_active_slug_version_uq ON tools (slug, version) WHERE deleted_at IS NULL;

      CREATE TABLE workers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        role TEXT NOT NULL CHECK (length(trim(role)) > 0),
        description TEXT,
        domain_id UUID NOT NULL REFERENCES domains(id) ON DELETE RESTRICT,
        avatar_id TEXT,
        voice_id TEXT,
        runtime_profile_id TEXT NOT NULL CHECK (length(trim(runtime_profile_id)) > 0),
        workstation_profile_id TEXT,
        status worker_status NOT NULL DEFAULT 'draft',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX workers_active_slug_uq ON workers (slug) WHERE deleted_at IS NULL;
      CREATE INDEX workers_domain_id_idx ON workers (domain_id);
      CREATE INDEX workers_status_idx ON workers (status) WHERE deleted_at IS NULL;

      CREATE TABLE worker_skills (
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
        skill_id UUID NOT NULL REFERENCES skills(id) ON DELETE RESTRICT,
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (worker_id, skill_id)
      );
      CREATE INDEX worker_skills_skill_id_idx ON worker_skills (skill_id);

      CREATE TABLE worker_tools (
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
        tool_id UUID NOT NULL REFERENCES tools(id) ON DELETE RESTRICT,
        permissions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(permissions) = 'array'),
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (worker_id, tool_id)
      );
      CREATE INDEX worker_tools_tool_id_idx ON worker_tools (tool_id);

      CREATE TABLE tasks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        parent_task_id UUID REFERENCES tasks(id) ON DELETE RESTRICT,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        objective TEXT NOT NULL CHECK (length(trim(objective)) > 0),
        input JSONB,
        priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 0 AND 100),
        status task_status NOT NULL DEFAULT 'queued',
        idempotency_key TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        completed_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX tasks_idempotency_key_uq ON tasks (idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE INDEX tasks_worker_status_idx ON tasks (worker_id, status);
      CREATE INDEX tasks_parent_task_id_idx ON tasks (parent_task_id);
      CREATE INDEX tasks_created_at_idx ON tasks (created_at);

      CREATE TABLE task_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
        attempt INTEGER NOT NULL CHECK (attempt > 0),
        status task_run_status NOT NULL DEFAULT 'pending',
        runtime_provider TEXT NOT NULL,
        runtime_profile_version TEXT NOT NULL,
        context_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context_snapshot) = 'object'),
        output JSONB,
        error JSONB,
        started_at TIMESTAMPTZ,
        finished_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (task_id, attempt)
      );
      CREATE INDEX task_runs_status_idx ON task_runs (status);
      CREATE INDEX task_runs_created_at_idx ON task_runs (created_at);

      CREATE TABLE worker_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        sequence BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
        type TEXT NOT NULL CHECK (length(trim(type)) > 0),
        payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX worker_events_worker_sequence_idx ON worker_events (worker_id, sequence);
      CREATE INDEX worker_events_task_id_idx ON worker_events (task_id);
      CREATE INDEX worker_events_type_idx ON worker_events (type);

      CREATE TABLE memory_entries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
        class memory_class NOT NULL,
        source TEXT NOT NULL CHECK (length(trim(source)) > 0),
        content TEXT NOT NULL CHECK (length(trim(content)) > 0),
        importance DOUBLE PRECISION NOT NULL DEFAULT 0.5 CHECK (importance BETWEEN 0 AND 1),
        tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ
      );
      CREATE INDEX memory_entries_worker_class_idx ON memory_entries (worker_id, class) WHERE deleted_at IS NULL;
      CREATE INDEX memory_entries_task_id_idx ON memory_entries (task_id);
      CREATE INDEX memory_entries_tags_idx ON memory_entries USING GIN (tags);

      CREATE TABLE workstations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        profile_id TEXT NOT NULL,
        status workstation_status NOT NULL DEFAULT 'provisioning',
        container_id TEXT,
        workspace_volume TEXT,
        resource_limits JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(resource_limits) = 'object'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        stopped_at TIMESTAMPTZ,
        deleted_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX workstations_container_id_uq ON workstations (container_id) WHERE container_id IS NOT NULL;
      CREATE INDEX workstations_worker_status_idx ON workstations (worker_id, status) WHERE deleted_at IS NULL;

      CREATE TABLE meeting_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
        provider TEXT NOT NULL,
        external_meeting_id TEXT NOT NULL,
        objective TEXT,
        status meeting_status NOT NULL DEFAULT 'scheduled',
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
        scheduled_at TIMESTAMPTZ,
        joined_at TIMESTAMPTZ,
        left_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX meeting_sessions_provider_external_uq ON meeting_sessions (provider, external_meeting_id);
      CREATE INDEX meeting_sessions_worker_status_idx ON meeting_sessions (worker_id, status);

      CREATE TABLE audit_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        worker_id UUID REFERENCES workers(id) ON DELETE SET NULL,
        task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
        action TEXT NOT NULL CHECK (length(trim(action)) > 0),
        resource_type TEXT NOT NULL,
        resource_id TEXT,
        result audit_result NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX audit_logs_worker_created_idx ON audit_logs (worker_id, created_at);
      CREATE INDEX audit_logs_task_id_idx ON audit_logs (task_id);
      CREATE INDEX audit_logs_action_created_idx ON audit_logs (action, created_at);

      CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER domains_set_updated_at BEFORE UPDATE ON domains
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER skills_set_updated_at BEFORE UPDATE ON skills
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER tools_set_updated_at BEFORE UPDATE ON tools
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER workers_set_updated_at BEFORE UPDATE ON workers
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER tasks_set_updated_at BEFORE UPDATE ON tasks
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER memory_entries_set_updated_at BEFORE UPDATE ON memory_entries
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER workstations_set_updated_at BEFORE UPDATE ON workstations
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
      CREATE TRIGGER meeting_sessions_set_updated_at BEFORE UPDATE ON meeting_sessions
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE IF EXISTS audit_logs;
      DROP TABLE IF EXISTS meeting_sessions;
      DROP TABLE IF EXISTS workstations;
      DROP TABLE IF EXISTS memory_entries;
      DROP TABLE IF EXISTS worker_events;
      DROP TABLE IF EXISTS task_runs;
      DROP TABLE IF EXISTS tasks;
      DROP TABLE IF EXISTS worker_tools;
      DROP TABLE IF EXISTS worker_skills;
      DROP TABLE IF EXISTS workers;
      DROP TABLE IF EXISTS tools;
      DROP TABLE IF EXISTS skills;
      DROP TABLE IF EXISTS domains;
      DROP FUNCTION IF EXISTS set_updated_at();
      DROP TYPE IF EXISTS audit_result;
      DROP TYPE IF EXISTS memory_class;
      DROP TYPE IF EXISTS meeting_status;
      DROP TYPE IF EXISTS workstation_status;
      DROP TYPE IF EXISTS task_run_status;
      DROP TYPE IF EXISTS task_status;
      DROP TYPE IF EXISTS worker_status;
    `);
  }
}
