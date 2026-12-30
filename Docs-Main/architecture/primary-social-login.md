# Velnox primary marketplace social login and Google registration

## Scope and launch gate
This additive candidate uses the existing Neon marketplace PostgreSQL database, not a second user store or Neon managed Auth. Web buyer and seller accounts share the same identity; seller login still requires an active enrolled shop. VelCenter's owner/staff password + MFA remains unchanged. Existing email/password signup and login remain available. No SMS/email OTP or real payment work is introduced.

New VelShop visitors may choose Google, authorize the verified email/profile, and immediately receive a new buyer account and session if the canonical email is not already claimed. Existing Velnox accounts must sign in with their original password and explicitly connect Google; never match or take over by email. Returning users sign in by verified stable provider subject. Google-only registrations use an undisclosed random password credential to preserve existing session schema; they sign in with Google, may enroll a shop through VelShop, and cannot disconnect their sole provider. Password enrollment/recovery for Google-only accounts and native Android/Flutter/iOS login remain separate work. Unlinking a password account requires its password and revokes other marketplace sessions. VelSeller requires an existing active enrolled shop. LINE remains disabled. Never re-enable the isolated legacy Google QA route as a production workaround.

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

Google and LINE verified provider subjects are independent. Request openid/email/profile from Google; only openid/profile from LINE. Require Google email_verified=true for new registration, not to link or sign in to an existing provider subject. Keep Velnox email_verified_at NULL on new social registrations so provider login does not silently lift independent prelaunch commerce verification gates. Authorization code exchange uses PKCE, exact HTTPS redirect, server-generated nonce, one-time browser+surface+provider bound state, 10-minute expiry, provider-specific host validation and Turnstile action social_start. Never persist OAuth access/refresh/ID tokens. State and session cookies use Secure/HttpOnly; provider callback state is Lax, actual marketplace session Strict. No raw social identity or state table privileges are granted to PUBLIC.

## Neon rollout
Migration 0079 is already active on Neon. Migration 0080 is additive, mirrored, and pending explicit rollout approval. Grant only EXECUTE on social_google_signup(text,text,text,text,text) and social_google_only(text,text) to the existing velnox_provisional_runtime role. No raw table grants, owner credentials, payment/role changes, or existing credential edits. Deploy updated Pages gateways before the Worker because the new callback outcomes require recognition by Pages; the older Worker remains compatible with the new UI. The new Worker verifies both new scoped function grants before enabling. Verify provider callback and session readback with user-authorized accounts. A valid provider login is required and fixture passes alone do not establish live readiness.

The UI shows one action-bound managed Turnstile widget at a time with appearance=interaction-only, so Cloudflare itself decides whether to display a challenge. Server-side Siteverify, expected action/hostname, replay protection and rate limits are unchanged. Only a server-confirmed session permits navigation after callback; failure and account conflict remain visible.

## Verification
- `bun test workers/api/tests/primary-social.test.ts`: synthetic signed Google tokens, LINE provider stub, issuer/audience/nonce/expiry/tamper failures, route gating and Pages→Worker state/cookie/replay/CSRF checks.
- In-memory PostgreSQL: `VELNOX_SOCIAL_PGLITE_ROOT=/path/to/@electric-sql/pglite node database/tests/primary-social-pglite.mjs` applies all migrations for both schema lineages, verifies link/issue/unlink, cross-shop and staff rejection, one-time state, revoked session, Google signup/collision/duplicate/disabled accounts, and no public grants.
- Google OAuth link-only release is live; the Google registration upgrade is not deployed. Actual login with an authorized Google account remains to be verified. LINE configuration is intentionally deferred.
- `node scripts/verify-google-auth-browser.cjs`: compiled local Pages assets and fully intercepted browser network, no provider or DB writes.
