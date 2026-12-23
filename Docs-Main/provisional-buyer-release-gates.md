# Public provisional buyer release gates

This candidate implements, but does not publish, web/native auth. Shopping mutations
are separate and remain unavailable to provisional sessions. Default-off Worker
flag: `AUTH_PROVISIONAL_SIGNUP_ENABLED=1`. Apply migration 0024 and authorize a
limited runtime role before enabling. The Pages Worker binding and a dedicated least-privilege `AUTH_PROVISIONAL_DATABASE_URL` are required.
Canonical web paths are `/api/auth/provisional/{status,register,login,me,logout}`;
native paths are `/api/mobile-auth/provisional/{status,register,login,me,logout}`.

- Unverified email is a login label in a separate schema. It is not an ownership
  assertion, not reserved in the verified identity system, and not usable for
  OAuth linking, password reset, buyer checkout, seller enrollment, or payment.
- Web and mobile sessions use separately scoped, stored-as-hash opaque tokens
  and cannot satisfy existing buyer/seller/admin JWT checks. Use an HttpOnly,
  Secure, host-only cookie for web and a bearer token stored in OS secure storage
  for mobile. Never use the same token on different surfaces or put it in URLs.
- Registration always returns a generic acknowledgment. An active claim cannot
  be overwritten. Claims expire after 30 days and cannot be renewed by login.
  After expiry a new signup uses a new public identifier, and old tokens cannot
  access it. Do not attach commerce data or secrets to the provisional label.
- When email proof is added, verified signup uses existing separate verified
  identity storage and never copies old provisional data. Before any migration
  of provisional data, require a separately reviewed protocol proving control of
  both identities. Add an in-band expiry purge for old account/session records.
- Before public release, verify mandatory production Turnstile on the canonical
  origin and native canonical-host challenge WebView. Both surfaces use
  existing action names and the same durable rate controls.
  Do not extend the private pilot's challenge exemption or issue privileged JWTs.
- Test buying/selling separately on a gated sandbox with isolated virtual orders,
  seller role and store membership checks, no fulfillment, provider payment,
  settlement or payout. Keep the live commerce permission boundary unchanged.

## Optional explicit PostgreSQL KDF mode

Migration 0026 adds the mode `AUTH_PROVISIONAL_KDF_MODE=pgcrypto-bcrypt12`.
The Worker requires a unique random 32-byte secret encoded as exactly 64 hex
characters in `AUTH_PROVISIONAL_PASSWORD_PEPPER`. Never reuse any existing key.
It sends only a domain-separated 64-character HMAC digest to the database KDF,
not the password or pepper. Use encrypted DB transport and do not log KDF
query parameters or password transport bodies.

Migration 0026 requires pgcrypto in `public`. Grant the KDF role only `USAGE`
on `velnox_provisional_kdf` and `EXECUTE` on
`velnox_provisional_kdf.bcrypt12(text,text)`; no KDF schema creation or ownership
rights. Scope identity table access separately only to its required operations.
The function fails immediately with no KDF work if all four transaction slots
are occupied. The Worker consumes the durable IP and email limits before KDF.
Never enable this mode without realistic budget/latency checks.

Bcrypt12 credentials use their own versioned format. No retry silently switches
algorithm. Existing provisionals with PBKDF2 require the existing verified
provider to log in; if that provider is unavailable, they fail closed until it
is restored. Keep the pepper for the entire lifespan of credentials using it.
