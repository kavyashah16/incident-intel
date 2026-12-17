CREATE TABLE dashboard_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id),
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL
);

CREATE TABLE dashboard_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES dashboard_users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE INDEX dashboard_sessions_user_idx ON dashboard_sessions (user_id, expires_at);
