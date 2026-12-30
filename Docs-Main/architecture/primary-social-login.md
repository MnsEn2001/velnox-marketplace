# Velnox primary marketplace social login (web candidate)

## Scope and launch gate
This additive candidate uses the existing Neon marketplace PostgreSQL database, not a second user store or Neon managed Auth. Web buyer and seller accounts share the same identity; seller login still requires an active enrolled shop. VelCenter's owner/staff password + MFA remains unchanged. Existing email/password signup and login remain available. No SMS/email OTP or real payment work is introduced.

First sign in using the existing Velnox password, then connect Google or LINE on the account screen. Returning users can sign in by the linked provider's verified stable subject. Unlink requires the password again and revokes other marketplace sessions. Social login does not automatically match email or create a new account; a new person registers a normal Velnox account first. Native Android/Flutter/iOS SDK integration and direct provider registration are separate unfinished work. Never re-enable the isolated legacy Google QA route as a production workaround.

## Provider configuration
Create/select the Velnox project in Google Auth Platform and LINE Login channel in LINE Developers. Register the exact HTTPS callback URIs on each provider:

| Login | VelShop | VelSeller |
|---|---|---|
| Google | `https://velshop.pages.dev/api/auth/provisional/social/google/callback` | `https://velseller.pages.dev/api/auth/provisional-seller/social/google/callback` |
| LINE | `https://velshop.pages.dev/api/auth/provisional/social/line/callback` | `https://velseller.pages.dev/api/auth/provisional-seller/social/line/callback` |

Keep provider credentials only in Worker secrets, not Pages variables, browser bundle, source, GitHub logs or chat:
- PRIMARY_GOOGLE_CLIENT_ID / PRIMARY_GOOGLE_CLIENT_SECRET
- PRIMARY_LINE_CHANNEL_ID / PRIMARY_LINE_CHANNEL_SECRET

Google OAuth documentation: https://developers.google.com/identity/openid-connect/openid-connect
LINE web login: https://developers.line.biz/en/docs/line-login/web/integrate-line-login/
LINE ID-token verification: https://developers.line.biz/en/docs/line-login/verify-id-token/
LINE PKCE: https://developers.line.biz/en/docs/line-login/integrate-pkce/

Google and LINE verified provider subjects are independent. Request only openid/profile scopes. Authorization code exchange uses PKCE, exact HTTPS redirect, server-generated nonce, one-time browser+surface+provider bound state, 10-minute expiry, provider-specific host validation and Turnstile action social_start. Never persist OAuth access/refresh/ID tokens. State and session cookies use Secure/HttpOnly; provider callback state is Lax, actual marketplace session Strict. No raw social identity or state table privileges are granted to PUBLIC.

## Neon rollout
Migration 0079 is mirrored in both schema lineages and does not grant runtime access or modify existing account/session records. Test on a schema-only branch or disposable PostgreSQL, never against customer data. Review existing limited marketplace Worker role and grant EXECUTE only on the six social RPCs (social_start, social_consume, social_link, social_issue, social_linked, social_unlink) after approval; do not grant raw table access or owner rights. Existing account principal, password_lookup, rate-limit and password KDF permissions must already work. Keep AUTH_PRIMARY_SOCIAL_ENABLED off by default. Reuse AUTH_PROVISIONAL_DATABASE_URL, populated with the existing scoped marketplace runtime role. Set provider secrets per provider; missing credential or migration permission returns unavailable. Deploy Worker & Pages only after separate approval and verify exact callback roundtrip for each provider/surface using authorized test accounts. A valid actual login is required; fixture passes alone are not live readiness.

## Verification
- `bun test workers/api/tests/primary-social.test.ts`: synthetic signed Google tokens, LINE provider stub, issuer/audience/nonce/expiry/tamper failures, route gating and Pages→Worker state/cookie/replay/CSRF checks.
- In-memory PostgreSQL: `VELNOX_SOCIAL_PGLITE_ROOT=/path/to/@electric-sql/pglite node database/tests/primary-social-pglite.mjs` applies all migrations for both schema lineages, verifies link/issue/unlink, cross-shop and staff rejection, one-time state, revoked session, and no public grants.
- Live provider configuration is not established: Google Console returned 403 and LINE Console requires owner sign-in. No production migration, provider credentials, deployment or real OAuth login has been performed.
