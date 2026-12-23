-- Additive synthetic seller credential format; no accounts, grants or secrets created.
BEGIN;
DO $$
BEGIN
 IF to_regclass('public.velnox_qa_environment') IS NULL THEN RAISE EXCEPTION 'marker missing'; END IF;
 IF (SELECT count(*) FROM public.velnox_qa_environment)<>1 OR NOT EXISTS
 (SELECT 1 FROM public.velnox_qa_environment WHERE marker ~ '^[a-f0-9]{64}$') THEN RAISE EXCEPTION 'invalid marker'; END IF;
END $$;
ALTER TABLE velnox_seller_qa.accounts ADD COLUMN machine_credential_hash text
 CHECK(machine_credential_hash ~ '^\$vqa1-hmac-sha256\$[a-f0-9]{32}\$[a-f0-9]{64}$');
CREATE FUNCTION velnox_seller_qa.ready_machine(marker text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_seller_qa.marked($1) AND EXISTS (
 SELECT 1 FROM velnox_seller_qa.accounts a JOIN public.users u ON u.id=a.user_id
 JOIN public.sellers se ON se.user_id=u.id
 WHERE a.enabled AND lower(u.email)=a.email AND u.role='seller' AND u.status='active'
 AND a.machine_credential_hash ~ '^\$vqa1-hmac-sha256\$[a-f0-9]{32}\$[a-f0-9]{64}$'
 AND se.verification_status='verified' AND EXISTS(SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active'));
$$;
REVOKE ALL ON FUNCTION velnox_seller_qa.ready_machine(text) FROM PUBLIC;
CREATE FUNCTION velnox_seller_qa.login_candidate_machine(marker text, login_email text)
RETURNS TABLE(user_id uuid,password_hash text,credential_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.user_id,a.machine_credential_hash,a.credential_version
 FROM velnox_seller_qa.accounts a JOIN public.users u ON u.id=a.user_id
 JOIN public.sellers se ON se.user_id=u.id
 WHERE velnox_seller_qa.marked($1) AND a.enabled AND a.email=lower($2) AND lower(u.email)=a.email
 AND a.machine_credential_hash IS NOT NULL AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
 AND EXISTS(SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active');
$$;
REVOKE ALL ON FUNCTION velnox_seller_qa.login_candidate_machine(text,text) FROM PUBLIC;
-- Operator grants only EXECUTE on ready_machine(text), login_candidate_machine(text,text)
-- to the existing private seller runtime role. No direct account-table rights.
COMMIT;
