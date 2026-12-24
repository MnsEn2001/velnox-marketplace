# Primary VelCenter: real human operator identity (0041)

This is a **default-off** primary marketplace capability. It is not the
synthetic QA identity, and never grants access to the QA operator accounts.
Migration 0041 is additive (no seeded operators, markers, passwords, grants or
sessions). Deploy on the same primary schema lineage as 0040 only after local
tests. 0040's prior candidate review grant table stays untouched, but its
QA-linked records are **not** trusted; 0041's replacement review actor checks
the independent real operator actor and new explicit reviewer grant.

## Real operator boundary

- Only already independently verified existing users with exact role
  admin/owner/center_admin/center_superadmin, active status, canonical real
  email and email_verified_at, explicit enabled
  center_primary_operator_grants and matching enabled
  center_primary_staff_credentials can authenticate. Reserved domains
  .invalid/.test/.example/.localhost and example.com/net/org are refused.
  A customer email, existing marketplace login, QA identity, QA marker,
  synthetic machine credential, or caller asserted role is never sufficient.
- Only a credentialed operator can prove MFA with their chosen password (at
  least 15 chars) and authenticator app (SHA256-TOTP, 6 digits, 30 sec).
  Passwords are HMAC-SHA256-prehashed with a dedicated primary secret,
  then checked by pgcrypto bcrypt12 in PostgreSQL; no Worker PBKDF2 cap,
  no fast password hash and no machine mode. Account and IP rate counters
  are HMAC-keyed separately. Password success returns an internal short-lived
  one-use challenge and encrypted TOTP seed **only to the private worker**.
  The worker decrypts and verifies TOTP, and the finish RPC atomically claims
  challenge and replay counter; no challenge or seed is returned to the
  public gateway/browser. Browser gets only existing host-only secure
  HttpOnly SameSite Strict 15-minute session cookie. QA sessions are stored
  in other tables and cannot authenticate primary requests.
- Every primary request rechecks live role, email verification, enabled grant,
  credential version, unrevoked session and allowlist. Role/status/email,
  grant disable, credential rotation or disable invalidates sessions and
  pending challenges; re-enabling does not revive them.
- Product review additionally requires enabled
  center_primary_product_reviewer_grants, current session, seller verification
  and product eligibility. The previous QA grant cannot authorize any action.
  No seller KYC action, staff provisioning, user role change, finance or
  shipping booking is exposed. Synthetic overview is disabled in real mode;
  existing portal UI displays only enabled primary capabilities.

## Owner-authorized secure setup (not performed by the migration or assistant)

Actual human enrollment is a privileged owner operation outside the public
Worker and needs the independently verified operator's agreement. Do not
create or promote a marketplace account by matching an email. Do not seed
QA/placeholder identities, or fabricate email verification or MFA.
1. Verify owner-approved user ID, live role and email proof through the separate
   trusted company process; use the existing account only if authorized.
   Require exactly one eligible row and stop on mismatch. Never change
   users.role, email_verified_at, email or marketplace password via this flow.
2. Create a dedicated LOGIN role named velnox_center_primary_runtime through
   authorized Neon role provisioning. Configure its password in the secure
   Worker secret store. It must not inherit QA grants, owner/superuser rights,
   or direct table/column claims. Explicitly audit role memberships,
   has_table_privilege and has_any_column_privilege. Never call the owner-role
   database URL from the Worker. Runtime asserts exact role name and checks
   sensitive raw grants on every real authentication.
3. Generate four independent random 32-byte lower-hex secrets in a trusted
   private local administrator session: database marker, AES-GCM TOTP key,
   rate HMAC key, password prehash pepper. Do not reuse any QA keys. Configure
   them via secret management; neither credentials nor secret values belong
   in Git, shell history, chat, screenshots, logs or shared artifacts.
   Insert just the marker into center_primary_environment with bound parameter
   using the trusted provisioning connection. Do not return its value.
4. The actual operator selects a private high-entropy passphrase. On an
   authorized local admin device using a secret-safe input method, call
   primaryStaffPasswordPrehash(password, pepper) from primary-service.ts
   and encryptStaffTotpSeed(seedBytes, exactUserId, encryptionKey) from totp.ts.
   The seedBytes must be generated cryptographically (32 bytes) and enrolled
   directly into the operator's authenticator using SHA256/6 digits/30s. Raw
   seed or provisioning QR/URI must not be sent through chat or saved in shared
   files. Do not display the passphrase, HMAC prehash or encryption key. Keep
   them in process memory only; clear temporary seed bytes. The derived
   prehash is password-equivalent and must not be retained after provisioning.
   Use a trusted parameterized administrative transaction, with exact ID/role
   eligibility checks, to provision:
   - enabled center_primary_operator_grants(user_id)
   - center_primary_staff_credentials(user_id,assigned_role,password_hash,
     totp_secret_box,enabled), where password_hash is computed by
     public.crypt(boundPrehash,public.gen_salt('bf',12)) and totp_secret_box
     is the encrypted result. Never pass the raw passphrase or seed to SQL.
   No public enrollment, password reset, secret read, or grant editing RPC.
   Verify the operator can log in with fresh MFA before granting capabilities.
5. Grant only these auth RPCs to the dedicated runtime, never tables or
   internal operator actor. Example (execute as authorized owner, only after
   the role and exact migration exist):

```sql
GRANT USAGE ON SCHEMA public TO velnox_center_primary_runtime;
GRANT EXECUTE ON FUNCTION public.center_primary_staff_ready(text,text[]),
 public.center_primary_staff_begin(text,text,text,text,text),
 public.center_primary_staff_finish(text,uuid,bigint,text),
 public.center_primary_staff_principal(text,text),
 public.center_primary_staff_logout(text,text)
 TO velnox_center_primary_runtime;
```

For product review, separately approve an actual existing enabled primary
operator. Insert/enable center_primary_product_reviewer_grants for that exact
ID (no seeded entries), then grant the public business RPCs only:

```sql
GRANT EXECUTE ON FUNCTION public.center_primary_product_review_queue(text,text),
 public.center_primary_product_review_decide(text,text,uuid,text,text)
 TO velnox_center_primary_runtime;
```

Do not grant these to velnox_center_qa_runtime or hand over owner credentials.

6. Private Center Worker (workers.dev and preview URLs remain disabled; only
   Pages same-origin binding): set CENTER_PRIMARY_DATABASE_URL to dedicated
   primary runtime secret connection, CENTER_PRIMARY_DATABASE_MARKER,
   CENTER_PRIMARY_ENCRYPTION_KEY, CENTER_PRIMARY_RATE_LIMIT_KEY,
   CENTER_PRIMARY_PASSWORD_PEPPER and CENTER_PRIMARY_ALLOWED_EMAILS (explicit
   comma-separated verified operators, max 8, not QA identity). Preserve
   existing QA keys isolated. Historical private Worker ENVIRONMENT=qa
   describes the prelaunch runtime only, not primary data. Primary mode is
   exclusive: set CENTER_PRIMARY_ENABLED=1 only after explicit enrollment
   and scoped RPC readiness. Missing/invalid primary settings cannot fall
   back to QA. Never enable CENTER_PRIMARY_MODERATION_ENABLED until actual
   human MFA and reviewer provisioning are verified. Keep feature off if not.
7. Validate primary status, successful actual login via existing VelCenter
   form, primary me, session logout/revocation and endpoint denials. Require
   actual operator authorization; do not create a fake privileged account or
   use synthetic real-looking identities on primary. Keep inactive capabilities
   disabled. Password/MFA reset is a supervised privileged operation only and
   must revoke old sessions; expiry or retention cleanup is a separate
   authorized maintenance action.

## Tests

`scripts/verify-center-primary-identity-postgres.sh` starts a disposable
loopback PostgreSQL and runs actual Pages gateway, Worker handler and DB RPCs.
Run both clean and mirrored worker migrations. Fixtures do not send email,
call providers, mutate real Neon or use an actual user identity. Tests verify
real-style enrollment prerequisites, bcrypt without Worker PBKDF2, explicit
MFA and replay race, QA/incorrect/overprivileged connection/cross-origin denies,
actual draft moderation with KYC gate, audit/concurrency, grant/session
revocation and no raw grants. Existing QA tests independently retain the
synthetic-only flow and assert no candidate QA grant can authorize primary.
Actual real human enrollment and deployed MFA verification remain pending.
