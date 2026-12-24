# VelSeller prelaunch private HTTP pilot (candidate; not deployed)

Dedicated to the marked primary database; not production signup. On the existing Auth page expose a closed prelaunch pilot, never authenticated legacy dashboards until vetted. No arbitrary signup, real account, payout, payment, order, profile edit, role changes, uploads or publication.

## Routes and cookies
Only canonical https://velseller.pages.dev Pages Functions gateway can reach private binding VELNOX_SELLER_QA for Worker velnox-seller-qa. GET status/me/shop/products, POST login/logout/shops/:uuid/drafts under /api/seller-qa/. JSON envelope {success,data} or {success:false,error:{code,message}}. No browser JWT, refresh or Authorization header. __Host-velseller_qa Secure HttpOnly SameSite=Strict Path=/, 15 min, no Domain. Browser uses same-origin relative URLs with credentials included; POST JSON.
- GET status -> {sellerLogin,serviceConfigured}; false before dependencies/credential/marker gate.
- POST login -> {user:{id,email,name,role:"seller",sellerAccess:true}}, sets cookie. Body {email,password,turnstileToken}, min password 15. Real Turnstile action password_login verifies exact seller hostname. GET me returns same user shape.
- POST logout body {} -> {} and expired cookie.
- GET shop -> {isSeller:true,status:"approved",seller:{id,name,verificationStatus:"verified"},shops:[{id,name,slug,status}]}.
- GET products -> array (bound 500) of owned active-shop product summaries {id,shopId,name,slug,categoryId,categorySlug,price,currency,status,inventory:{quantity,reservedQuantity,available}}.
- POST shops/:uuid/drafts -> 201 summary. Body {categoryId,name,description,priceBaht,originalPriceBaht?,totalQuantity}; integer THB, initial stock, draft only, no media/publish/arbitrary fields. At most 50 existing drafts/shop. Session, account version, expiry, ownership checked. No anonymous writes.

## Real marked primary deployment checklist (requires owner authorization)
Do not run on a public-production database. Source database/qa-only/0002_seller_portal.sql (NOT shared migration lineage). Inspect actual primary marker exists, both existing synthetic .invalid seller fixtures, verified seller status, active shops, exact fixture emails and user IDs; check schema absence. Do NOT create additional user/seller/shops, copy buyer IDs, alter public user password hash, mark email verified or use production account emails. Apply SQL as reviewed owner in a transaction; no PUBLIC access, credentials or grants are created.

Create distinct SQL login with generated password stored only as Worker secret. Choose actual database name and review role membership; do not use elevated Neon managed UI role or owner DSN. SQL template:

    CREATE ROLE velnox_seller_qa_runtime LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOINHERIT NOBYPASSRLS PASSWORD '<generated-secure-password>';
    GRANT CONNECT ON DATABASE neondb TO velnox_seller_qa_runtime;
    GRANT USAGE ON SCHEMA velnox_seller_qa TO velnox_seller_qa_runtime;
    GRANT EXECUTE ON FUNCTION
      velnox_seller_qa.ready(text), velnox_seller_qa.rate(text,text,text),
      velnox_seller_qa.login_candidate(text,text), velnox_seller_qa.issue(text,uuid,integer,text),
      velnox_seller_qa.me(text,text), velnox_seller_qa.logout(text,text),
      velnox_seller_qa.shop(text,text), velnox_seller_qa.products(text,text),
      velnox_seller_qa.draft(text,text,uuid,uuid,text,text,bigint,bigint,integer)
      TO velnox_seller_qa_runtime;

No SELECT/INSERT/UPDATE grants on any tables, no role membership, no EXECUTE on internal actor/marked helpers. Verify role not owner and has no effective access to public.users (especially password_hash), products, shops, orders or QA credential/session tables. If existing PUBLIC permissions unexpectedly confer access, stop and review rather than broadly revoke live.

Provision each of the TWO exact synthetic fixture IDs selected from the actual primary DB. Generate different high-entropy passwords and hash using existing 600,000-iteration PBKDF2 hashPassword helper in trusted environment. Do not print credentials, write to files, commit or expose hashes. SQL parameter template (pass approved fixture user ID and hash; assert exactly one returned row per fixture):

    INSERT INTO velnox_seller_qa.accounts(user_id,email,password_hash,enabled)
    SELECT u.id,lower(u.email),$2,true
    FROM public.users u JOIN public.sellers se ON se.user_id=u.id
    WHERE u.id=$1 AND lower(u.email) ~ '^[^[:space:]@]+@[^[:space:]@]+\.invalid$'
      AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
      AND EXISTS(SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active')
    RETURNING user_id;

For rotation update only exact QA account hash and increment credential_version; disabling it invalidates sessions. Sessions are 15 minutes opaque SHA-256 token hashes. Disable Worker flag and revoke schema execution after QA; never delete records without authorization. Expired rate/session rows should be cleaned via approved bounded retention job, not elevated runtime privileges.

Deploy dedicated workers/api/src/seller-qa-worker.ts via wrangler.seller-qa.jsonc (workers_dev=false, preview URLs false, no routes). Keep SELLER_QA_ENABLED=0 until reviewed. Secure per-Worker secrets DATABASE_URL restricted-role DSN, SELLER_QA_DB_MARKER existing exact marker, SELLER_QA_RATE_KEY distinct random 32+ bytes, SELLER_TURNSTILE_SECRET_KEY real seller-host challenge secret; ENVIRONMENT=qa. Bind private Worker only to actual VelSeller Pages production via VELNOX_SELLER_QA, preview binding absent. Verify Git builds root Pages Functions; no Workers.dev exposure.
Once reviewed: flag SELLER_QA_ENABLED=1; verify status, sign in independently with both synthetic credentials through real seller page & real Turnstile; each sees own shops/products. Create clearly labeled QA draft only, confirm actual ownership/stock/price; cross-shop draft denied, logout revoked, no anonymous/profile/center access. Pilot only; not production signup.

## Verification
scripts/verify-seller-qa-http-postgres.sh using disposable local PG binary and pg module. Both clean and Worker lineages with separate NOINHERIT SQL test login, function EXECUTE only, no table rights. Two separate synthetic sellers, same-origin Pages gateway, distinct real SQL session hashes, scope, cross-seller denial, integer THB draft stock, logout, suspension/credential rotation, rate limits, absent marker. Challenge verifier is injected deterministic fixture in local tests only; production uses real Siteverify. Actual Cloudflare, Neon provisioning and live browser login NOT yet verified.

## Hosted Worker prelaunch machine credentials
A live hosted Cloudflare Worker capability probe on 23 Dec 2026 confirmed the prescribed 600,000-round PBKDF2 password KDF was not supported. Do not reduce the KDF or use fast hashing for human-chosen passwords. Apply the additive QA-only 0003_seller_machine_credentials.sql only to the marked primary prelaunch database. Grant EXECUTE on velnox_seller_qa.ready_machine(text) and velnox_seller_qa.login_candidate_machine(text,text) only to the existing confined seller runtime role. No new table grants. The original PBKDF2 hashes remain untouched; rotate the exact two synthetic account rows only by setting machine_credential_hash and incrementing credential_version. Generate credentials with generateSellerMachineCredential(userId,pepper); the returned operator-generated vqa1_ + 64 hex token has 256 random bits. Store only salted, account-bound HMAC in the database and a distinct 64hex SELLER_QA_PASSWORD_KEY in Worker secret storage. Explicit SELLER_QA_MACHINE_CREDENTIALS=1 allows only machine credential RPC; no PBKDF2 fallback. No changes to real Turnstile action/hostname enforcement or seller tenant boundaries; disable SELLER_QA_ENABLED to rollback, and do not expose this pilot in public production.

Local HTTP tests passed both migration lineages with two isolated users in machine mode. Actual seller login remains contingent on a successfully completed real Turnstile challenge; a readiness endpoint alone does not prove authentication.
