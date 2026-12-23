-- The new mode accepts only a domain-separated application HMAC, not a raw password.
-- Deployment must grant only USAGE and EXECUTE on the KDF function to its caller.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE SCHEMA velnox_provisional_kdf;
REVOKE ALL ON SCHEMA velnox_provisional_kdf FROM PUBLIC;

CREATE FUNCTION velnox_provisional_kdf.bcrypt12(prehash text, previous_hash text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  slot integer;
  candidate text;
BEGIN
  IF prehash IS NULL OR prehash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid KDF input' USING ERRCODE = '22023';
  END IF;
  IF previous_hash IS NOT NULL AND previous_hash !~ '^\$2a\$12\$[./A-Za-z0-9]{53}$' THEN
    RAISE EXCEPTION 'invalid KDF format' USING ERRCODE = '22023';
  END IF;

  -- Four global transaction slots. Fail closed without queuing more KDF work.
  FOR slot IN 1..4 LOOP
    IF pg_catalog.pg_try_advisory_xact_lock(7186061, slot) THEN
      IF previous_hash IS NULL THEN
        RETURN public.crypt(prehash, public.gen_salt('bf',12));
      END IF;
      candidate := public.crypt(prehash, previous_hash);
      RETURN CASE WHEN candidate = previous_hash THEN 'match' ELSE 'mismatch' END;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'KDF capacity exceeded' USING ERRCODE = '55P03';
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_kdf.bcrypt12(text,text) FROM PUBLIC;
