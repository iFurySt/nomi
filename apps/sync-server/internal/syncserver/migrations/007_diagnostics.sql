CREATE TABLE sync_diagnostics (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 report jsonb NOT NULL
);
CREATE INDEX sync_diagnostics_age ON sync_diagnostics(created_at);
CREATE INDEX sync_diagnostics_user ON sync_diagnostics(user_id,created_at);
