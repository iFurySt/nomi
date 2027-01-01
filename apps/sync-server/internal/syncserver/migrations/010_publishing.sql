-- Keep idempotency and channel receipts, never article contents or credentials.
CREATE TABLE publishing_attempts (
  sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id text NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
  channel text NOT NULL,
  note_key text NOT NULL,
  attempt_id uuid NOT NULL,
  version text NOT NULL,
  receipt jsonb NOT NULL,
  UNIQUE (owner_id, channel, note_key, attempt_id),
  CHECK (receipt->>'id' = attempt_id::text AND receipt->>'version' = version)
);
CREATE INDEX publishing_history ON publishing_attempts (owner_id, channel, note_key, sequence DESC);
