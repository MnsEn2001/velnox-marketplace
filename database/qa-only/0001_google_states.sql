-- QA-ONLY: apply manually to the isolated velnox-auth-qa branch, never as a production migration.
-- Fail closed if the QA environment marker table is absent or empty.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.velnox_qa_environment) THEN
    RAISE EXCEPTION 'Missing isolated QA marker';
  END IF;
END $$;
CREATE TABLE public.velnox_qa_google_states (
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[A-Za-z0-9_-]{43}$'),
  browser_hash text NOT NULL CHECK (browser_hash ~ '^[A-Za-z0-9_-]{43}$'),
  verifier text NOT NULL CHECK (verifier ~ '^[a-f0-9]{64}$'),
  nonce text NOT NULL CHECK (nonce ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE INDEX velnox_qa_google_states_expiry ON public.velnox_qa_google_states(expires_at);
