-- Provisional registration is separate from verified users and OAuth identities.
CREATE SCHEMA velnox_provisional;
REVOKE ALL ON SCHEMA velnox_provisional FROM PUBLIC;
CREATE TABLE velnox_provisional.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id uuid NOT NULL DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  password_hash text NOT NULL CHECK (password_hash ~ '^\$pbkdf2-sha256\$i=600000\$[0-9a-f]{32}\$[0-9a-f]{64}$' OR password_hash ~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'),
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '30 days')
);
CREATE TABLE velnox_provisional.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL REFERENCES velnox_provisional.accounts(id) ON DELETE CASCADE,
  lease_id uuid NOT NULL,
  surface text NOT NULL CHECK (surface IN ('web','mobile')),
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp() + interval '1 day')
);
REVOKE ALL ON ALL TABLES IN SCHEMA velnox_provisional FROM PUBLIC;
CREATE INDEX provisional_sessions_expires_idx ON velnox_provisional.sessions (expires_at);
