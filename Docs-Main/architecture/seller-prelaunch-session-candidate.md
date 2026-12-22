# Seller prelaunch session candidate (not wired or deployed)

This increment is a backend-only gate for the original VelSeller portal.
It is **not** seller signup, KYC, production email proof, or a promise of live
seller access. The existing Worker/Pages global route restrictions remain closed.

## Prerequisites for an explicit, separately reviewed release

1. Use the same primary Neon database and the existing prelaunch marker table
   already provisioned for the buyer pilot. No additional test database is
   required. Authorize a dedicated least-privilege seller login role.
2. Provision only one separately allowlisted synthetic `*.example.invalid`
   seller for the pilot using a strong hashed password, active seller role,
   reviewed seller verification and active owned shop. Never mark an email as
   verified if it was not; never promote an ordinary buyer through signup.
   Provisioning is an owner/admin-authorized operation, not a public route.
3. Bind a private seller Worker only to the canonical VelSeller Pages site.
   Set the explicit pilot flag, QA environment, exact marker, synthetic email,
   independent random signing key and rate-limit HMAC key (never reuse the buyer
   or staff keys), and valid Turnstile secret with the exact seller hostname.
   The new service uses the distinct issuer `velnox-seller-prelaunch` and
   audience `velseller.pages.dev`, not the buyer audience.
4. Narrow database permissions. The gate reads only eligible identities and
   current sessions. It inserts/updates namespaced session rows, and reads/
   updates the persistent rate limits. No generic user/role or product mutation
   is permitted. The atomic login/draft SQL uses `FOR SHARE` to serialize
   eligibility changes; PostgreSQL requires UPDATE privilege on at least one
   column of each table locked. Do **not** grant broad identity/shop/catalog
   UPDATE rights to the worker. Prefer narrow, reviewed SECURITY DEFINER functions
   with schema-qualified references, fixed search_path and PUBLIC EXECUTE
   revoked, or explicitly tested harmless column-level lock grants. This
   privilege boundary is still a release gate and must be checked as the
   actual restricted role in disposable PostgreSQL.
5. Wire only seller login/me/logout and the verified status/profile/product
   reads into exact-origin Pages Functions; return a 15-minute host-only,
   Secure, HttpOnly, SameSite cookie, not a token JSON or URL. Use a trusted
   edge client IP (never body supplied). Keep cross-site CORS, arbitrary
   redirect, refresh, and generic legacy routes closed. Rate limits are
   fail-closed. Login again after expiry; no refresh token is emitted.
   Password reset/provisioning must revoke seller sessions explicitly.
6. Validate actual siteverify and session round trip on the canonical portal
   with the invited synthetic identity. Exercise wrong portal, buyer JWT and
   different seller, pending/rejected/suspended account/store, changed role,
   expired/revoked token, and verify current DB data. Test with owner-controlled
   CAPTCHA; local fixture approval is not evidence of live provider delivery.
7. Keep staff/owner MFA and granular permissions separate, deploy review
   routes individually, and never open Stripe live mode or real shipping.

Run `scripts/verify-seller-prelaunch-session-postgres.sh` with the disposable
local PostgreSQL tooling (never Neon production). Both schema lineages exercise
synthetic seller credentials, fixture challenge, exact portal/marker,
namespaced expiry/revocation, role/shop drift, and buyer session isolation.
Existing seller draft writer also remains unwired to live routes until this
gate is integrated and inspected.
