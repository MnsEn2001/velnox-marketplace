# VelCenter private prelaunch identity HTTP gate

This is not a general admin backend. It provides just a locally verified staff identity boundary for the canonical `https://velcenter.pages.dev` before accepting any staff access. Never route the existing legacy admin API into it; those handlers still require separate authorization, schema and workflow review. The product-review service is an independently tested candidate, **not wired** here because it currently requires verified marketplace email plus wider row-lock privileges. Do not manufacture email verification for synthetic staff or grant broad table UPDATE privileges just to unlock it.

## API and deployment contract

- Worker name `velnox-center-qa`, entry `workers/api/src/center-qa.ts`, config `workers/api/wrangler.center-qa.jsonc` (disabled). Do not use Workers.dev, preview, domain route or direct browser endpoint. Only Cloudflare service binding from VelCenter Pages `VELNOX_CENTER_QA` is admissible. The gateway is `functions/api/center-qa/[[route]].js`; use the original GitHub Pages project and existing UI.
- Gateway accepts only canonical HTTPS `velcenter.pages.dev` without a query, exact route and method, first-party Origin on POST, no other page's origin or cross-site fetch. Through the binding it calls `https://velnox-center-qa.internal/api/center-qa/...`. Only the selected Center cookie is forwarded; never browser Authorization, marketplace/seller cookies, credentials in query strings, or direct fetch fallback.
- `GET /api/center-qa/status` returns `{success:true,data:{serviceConfigured:boolean,staffLogin:boolean}}`; marker/keys/allowlist and at least one active, explicitly provisioned staff account are required for both true. No password hashes, identifiers, marker, or secret are returned.
- `POST /api/center-qa/login` JSON body strictly `{email,password,totp}` (password 15–128 characters, six digit TOTP, 4 KiB max). No role or person ID accepted from browser. Private worker uses dedicated durable IP/account limits and checks configured exact synthetic allowlist.
- `GET /api/center-qa/me` reads current DB-confirmed role/suspension/session/credential version, refuses expired or revoked sessions; `POST /api/center-qa/logout` body `{}` revokes selected session and deletes cookie. Login/session success payload `{success:true,data:{user:{id,name,email,role,audience:"velcenter",method:"password+totp"}}}`. Login sets `__Host-velcenter_staff` with opaque random token, Path=/, Secure; HttpOnly; SameSite=Strict; Max-Age=900; no Domain and no token JSON. No refresh or fallback to marketplace login.
- Invalid/expired login or session 401 `UNAUTHORIZED`, excessive attempts 429 `RATE_LIMITED`, invalid payload 400/415, wrong host/origin 404/403, disabled/not ready 503 `UNAVAILABLE`. Never return raw PostgreSQL exceptions or credential detail.
- The original-styled pilot UI needs a dedicated Center transport; do **not** mark global buyer auth logged in or expose any original management tabs based solely on this pilot. Scope is the isolated authenticated role card/logout until each protected service is wired. Do not expose public self-enrollment or recovery.

## Database and isolated privileges (approval before any primary DB writes)

1. Verify primary project/branch, schema lineage and 0015 migration contents; preflight that the QA marker table exists with one expected marker (don't read it into chat/logs), required `users` columns including canonical unique email, and previous role constraint includes operator roles. Apply the repository's identical additive `0015_staff_mfa_candidate.sql` from the correct lineage only once, with owner transaction. It creates Center-only credential/session/rate-limit tables and a revoking role/status trigger. Do not alter buyer roles or data.
2. Create dedicated role `velnox_center_qa_runtime` with generated unique high-entropy password in approved secure credential handling. No superuser, role creation, database creation or inherited owner privilege. Explicitly grant (as DB owner):

```sql
-- role creation password is supplied via secret-safe provisioner (never Git or chat).
-- CREATE ROLE velnox_center_qa_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ...;
GRANT CONNECT ON DATABASE neondb TO velnox_center_qa_runtime;
GRANT USAGE ON SCHEMA public TO velnox_center_qa_runtime;
GRANT SELECT(id,email,name,status,role) ON public.users TO velnox_center_qa_runtime;
GRANT SELECT ON public.velnox_qa_environment TO velnox_center_qa_runtime;
GRANT EXECUTE ON FUNCTION public.center_staff_login_user(text) TO velnox_center_qa_runtime;
GRANT SELECT, UPDATE(last_totp_counter) ON public.center_staff_credentials TO velnox_center_qa_runtime;
GRANT SELECT, INSERT, UPDATE(revoked_at) ON public.center_staff_sessions TO velnox_center_qa_runtime;
GRANT SELECT, INSERT, UPDATE ON public.center_staff_login_windows TO velnox_center_qa_runtime;
```

Verify runtime cannot UPDATE `users.role`, INSERT accounts or staff credentials, enable/rotate credentials, read password hash column in `users`, write products/orders, or grant privileges. Existing `PUBLIC` ACLs must be checked; do not grant owner/admin roles to runtime or broaden existing app role. Verify the app-specific SELECT and function permissions without exposing any rows.

3. Provision new, clearly synthetic identities only (examples `qa-center-admin@example.invalid` role `center_admin`, `qa-center-owner@example.invalid` role `owner`), not an existing person's account. Before write verify both addresses are unused and users role/checks; don't replace existing user hashes. Use owner-approved parameterized SQL `INSERT users(email,name,role) VALUES($1,$2,$3) RETURNING id`; don't fake `email_verified_at`. Generate independent strong password per account; hash with `hashPassword` from `workers/api/src/core/security/password.ts`. Generate 32-byte random TOTP seed per account, enroll via operator-only secure channel (time-based SHA-256, 30-second period, six digits). Encrypt seed with independent 32-byte AES-GCM key via `encryptStaffTotpSeed(seed,userId,encryptionKey)`, which binds AAD to user ID. Owner inserts using bound parameters:

```sql
INSERT INTO public.center_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled)
VALUES($1,$2,$3,$4,true);
```

Store password and TOTP seed only in owner-authorized secure password manager or ephemeral secret-safe runtime; do not print in logs, send in chat, commit, or create shared secret files. Store encrypted box/hash in table only. Do not reuse credentials or secret keys between buyers, sellers, or staff.

4. Configure private Worker, distinct secret bindings: `DATABASE_URL` (scoped runtime role connection), `CENTER_QA_DATABASE_MARKER` (existing primary prelaunch marker), `CENTER_QA_ENCRYPTION_KEY` (independent random 64 lowercase hex characters used for enrollment), `CENTER_QA_RATE_LIMIT_KEY` (different generated 64 lowercase hex), and `CENTER_QA_ALLOWED_EMAILS` (exact comma-separated synthetic email addresses, max eight). All secrets except non-secret enable/environment flags are injected via secure secret management. Do not use shared buyer JWT/DB credentials. Only after deployment verification turn `CENTER_QA_ENABLED=1` with `ENVIRONMENT=qa`; config defaults disabled. Set Pages service binding only on VelCenter project and deploy original GitHub branch. If no private service binding or credentials can safely be provided, leave off.

5. Verify readiness true on canonical same-origin status only after provisioned rows; test guest/CORS denial, admin and owner MFA login, correct assigned role, session cookie/no bearer JSON, logout and replay rejection in actual site. Browser tests must use actual TOTP in secure login controls and must not bypass protection. No payment, payout, staff creation, user role changes, moderation mutation or live stream activation as part of this identity gate. Before public launch remove pilot marker/flags, revoke/dispose synthetic sessions/credentials with approval, adopt separately approved staff provisioning/security controls instead of silently promoting these fixtures.

## Local evidence and limitations

`scripts/verify-center-qa-http-postgres.sh` starts a disposable loopback PostgreSQL cluster, applies one actual migration lineage, configures restricted runtime there, and tests the same Pages gateway → Worker HTTP fetch entry → PostgreSQL route. It includes admin/owner/staff positives, guest/customer/seller/excluded identity negatives, exact host/origin/method/body and role escalation denial, duplicate-cookie rejection, atomic TOTP replay, hashed session persistence, logout, suspension/rotation, and restricted runtime no self-grant. Existing `verify-staff-auth-postgres.sh` checks deeper credential/replay/rate semantics. This does not exercise any live provider or prove authenticated browser sessions on canonical Pages.

## Hosted Worker machine-credential update
See center-qa-machine-credential.md. The actual Cloudflare hosted capability probe confirmed the PBKDF2 KDF could not run. Two generated, random high-entropy synthetic staff credentials were rotated explicitly; human-password hashing was not modified. With CENTER_QA_MACHINE_CREDENTIALS=1 and dedicated CENTER_QA_PASSWORD_KEY, actual canonical VelCenter login, MFA, /me, logout, denial of TOTP reuse and denial of replay of the revoked cookie passed for both center_admin and owner. Primary Neon verified one MFA-proven and revoked session per role; no real customer account or payment altered. The browser form is live; the original private management tabs remain closed until each API is vetted.
