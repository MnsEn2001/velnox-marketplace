-- Before this migration on an existing database, audit case-insensitive duplicates.
-- Existing accounts are not silently declared verified.
ALTER TABLE public.users ADD COLUMN email_verified_at timestamptz;
CREATE UNIQUE INDEX users_email_canonical_unique ON public.users(lower(email));
CREATE TABLE public.auth_signup_challenges (
  email text PRIMARY KEY CHECK (email=lower(email) AND length(email)<=254),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX auth_signup_challenges_expiry ON public.auth_signup_challenges(expires_at);
CREATE TABLE public.auth_rate_windows (
  action text NOT NULL CHECK(action IN ('login','email_start','email_complete','refresh')),
  subject_hash text NOT NULL CHECK(subject_hash ~ '^[a-f0-9]{64}$'),
  window_end timestamptz NOT NULL,
  hits integer NOT NULL CHECK(hits BETWEEN 1 AND 1000000),
  PRIMARY KEY(action,subject_hash)
);
CREATE INDEX auth_rate_windows_expiry ON public.auth_rate_windows(window_end);
