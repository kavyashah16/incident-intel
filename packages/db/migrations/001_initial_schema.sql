CREATE TABLE
    tenants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now ()
    );

CREATE TABLE
    projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
        tenant_id uuid NOT NULL REFERENCES tenants (id),
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now (),
        UNIQUE (tenant_id, name)
    );

CREATE TABLE
    api_keys (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
        project_id uuid NOT NULL REFERENCES projects (id),
        name text NOT NULL,
        key_prefix text NOT NULL,
        key_hash text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now (),
        revoked_at timestamptz
    );

CREATE INDEX api_keys_project_id_idx ON api_keys (project_id);

CREATE TABLE
    events (
        project_id uuid NOT NULL REFERENCES projects (id),
        event_id uuid NOT NULL,
        occurred_at timestamptz NOT NULL,
        received_at timestamptz NOT NULL,
        message text NOT NULL,
        stack_trace text,
        environment text NOT NULL,
        release text,
        PRIMARY KEY (project_id, event_id)
    );

CREATE INDEX events_project_received_at_idx ON events (project_id, received_at DESC);