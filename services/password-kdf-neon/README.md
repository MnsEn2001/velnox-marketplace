# Optional first-party Neon Node KDF (candidate only)

The deployed Cloudflare Workers Free runtime may reject PBKDF2 at 600,000 iterations even though Miniflare accepts it (cloudflare/workerd#1346). A lower iteration count or JS/WASM workaround is **not** acceptable; actual Free CPU limits are 10ms/request. The KDF is not the authentication service: Pages, Workers, sessions, identity records, CAPTCHA, rate limits, email verification and RBAC remain unchanged. This candidate only offloads PBKDF2 to a trusted service on the owner's existing Neon project, in the same region. It preserves every existing PBKDF2 format without replacing or modifying a user hash. New hashes remain PBKDF2-SHA256/600,000/16-byte salt/32-byte output.

Official sources:
* https://github.com/cloudflare/workerd/issues/1346
* https://developers.cloudflare.com/workers/platform/limits/
* https://neon.com/docs/compute/functions/overview
* https://neon.com/functions

Neon Functions support Node.js 24 in AWS Singapore and advertise a Free allowance (10 active Capacity-Hours, 400 waiting Capacity-Hours, 1M invocations/project/month as checked on 2026-12-23). The actual project `floral-wind-68848201` was read-only confirmed in `aws-ap-southeast-1` (PG18). No function is provisioned here, and actual quota/configuration must be checked before deployment. No paid upgrade authorized.

## Trust and transport

Deploy only to an isolated existing QA branch with slug `velnoxkdf`; the exact returned function URL must match `https://<branch-id>-velnoxkdf.compute.c-<cell>.ap-southeast-1.aws.neon.tech/`. Do not transfer passwords to public third-party services or unrestricted URLs. Configure a unique 32-byte random secret as 64 hex characters through Function and Worker secret managers (not source code, not logs, not browser):

* Function secret: `VELNOX_KDF_SHARED_SECRET`.
* Worker: `AUTH_PASSWORD_KDF_MODE=neon-node`; `AUTH_PASSWORD_KDF_BRANCH=<exact QA branch ID>`; `AUTH_PASSWORD_KDF_URL=<exact returned HTTPS origin>`; `AUTH_PASSWORD_KDF_SECRET=<same secret>`.
* `AUTH_PASSWORD_KDF_RUNTIME_VERIFIED=0` by default. Change to 1 only after the exact installed candidate in the exact target runtime passes the independent hosted checks below. Reset after infrastructure/runtime/version changes. All password routes and verified signup stay unavailable until ready; separately verified Google readiness is independent.

The function has no DB imports or code that uses injected connection strings. It accepts only POST /, bounded JSON, exact allowlisted fields and 256-bit HMAC over timestamp, nonce, and request body. Signature constant-time verification, a 25s window, local bounded replay cache, cap of two concurrent derives per instance, and caller-side existing independent CAPTCHA + durable limiting limit attempts. The cache is *not distributed*, so TLS and the secret are the authentication trust boundary. No retry/fallback/downgrade. Never enable generic public forwarding; the browser cannot call the KDF directly. New deployment is a new trust and billing surface to review before enabling. Restrict Function metadata logs to exclude request headers/bodies. On a suspected leak, revoke both copies and leave readiness disabled.

## Release gates

1. Local `node --test services/password-kdf-neon/test.mjs` (Node24) and `bun test workers/api/tests/password-kdf.test.ts workers/api/tests/identity-readiness.test.ts workers/api/tests/qa-google.test.ts`. These are not hosted evidence.
2. Confirm project Free plan and available capacity. Deploy only if separately authorized, to an isolated QA branch with no live credentials and approved private secret. Call from a trusted tool using *synthetic* password and independently generated standard 600k hash. Require correct verification, wrong-password rejection, salt variance and newly generated hash independently equal Node crypto PBKDF2. Exercise missing signature, signed stale timestamp, invalid URL, malformed response and service unavailable. Confirm resource/billing measurements actual hosted Function and Worker gateway; no password/body logs.
3. Only then attest KDF readiness on that QA Worker; public production remains disabled. Test isolated role flows without primary user records and maintain actual Turnstile checks, email/provider gates and no production payment. If Function quotas/availability/timeout are unsuitable, retain fail-closed behavior and separately approve a managed Node host. An alternative is an identity-provider migration after a migration/security plan, not a weaker KDF.

Neon SQL bcrypt was not selected: pgcrypto bcrypt is adaptive but has a 72-byte input limit and would change stored credential format; if adopted it would need a reviewed peppered pre-hash, scoped grants, capacity/timeout tests and migration/recovery paths for old 600k hashes. The dedicated Node KDF preserves both existing and new credential format. No SQL schema, extension or primary user records changed in this candidate.
