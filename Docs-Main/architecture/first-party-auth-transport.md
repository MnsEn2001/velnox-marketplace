# First-party portal authentication candidate

The existing Vite Auth UI remains in `packages/shared/src/pages/Auth.tsx`.
The current public Pages builds and catalog Worker are not account-ready.
The candidate displays an explicit localized readiness message rather than
encouraging password submission to a route that is unavailable.

## Prerequisites, not automatic deployment

Each existing Cloudflare Pages project must build its original Vite app with
`VITE_AUTH_SAME_ORIGIN=1`, and deploy its own
`apps/<portal>/functions/api/auth/[[route]].js` Pages Functions directory
together with the app's normal dist output. Do not assume a repo-root Pages
build deploys app-local Functions automatically. Use the actual app project
directory with accessible workspace dependencies and verify the Functions
bundle on a disposable QA deployment first. Configure an explicit Pages
service binding named `VELNOX_API` to the *verified* account gateway Worker.
Missing binding fails closed. Do not enable the build flag on canonical Pages
until the Functions bundle and service binding are verified. Catalog uses
the existing public API origin independently.

Readiness contract:
`GET /api/auth/status` responds
`{success:true,data:{serviceConfigured:boolean,passwordLogin:boolean,verifiedSignup:boolean,staffLogin:false,legacySignup:false}}`.
The browser requires both first-party mode and the relevant server capability.
No flags should become true until that exact route is production-ready.
A customer can start verified signup by email; the 64-hex emailed code, display
name and a password of 15–128 characters are submitted in the completion step.
A fresh action-bound Turnstile token is required for each operation:
`password_login`, `email_signup_start`, and `email_signup_complete`.
After verified signup completes, use login to get a session.
Staff, Google, LINE and password reset remain disabled until dedicated security
flows are complete. Do not change those policies just to make the form submit.

The Functions gateway permits exactly status, password-login, email/start,
email/complete, me, refresh, logout with method and first-party origin checks.
It discards non-session browser cookies and never forwards browser
Authorization headers or accepts bearer/refresh tokens in JSON. Upstream
session cookies are rewritten host-only Secure HttpOnly SameSite=Lax with caps,
and token values are stripped from JSON response. Legacy browser token keys
are cleared; URL tokens are discarded, never ingested. Each portal gets its
own host-scoped session — no assumed cross-domain SSO.

Only auth routes are forwarded. Private non-auth API routes, verified mail delivery,
MFA, seller onboarding and all commerce workflows remain separate launch gates;
do not enable them via a broad prefix proxy. Local mocks validate the gateway
contract only, not a live Cloudflare service binding or provider.

Verification:
`node --test packages/shared/cloudflare/identity-gateway.test.mjs`
and typecheck all original web apps. Prior to launch verify real first-party
cookies in mobile Safari/Chrome with third-party cookies blocked, token replay
and Action mismatch, Origin mismatch, login reload + logout and distinct portal
sessions. Never use production passwords or create test accounts in the public
data set for these isolated tests.
