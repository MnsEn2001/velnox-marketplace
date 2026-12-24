# Private company owner enrollment
A first-owner invitation is issued only by an authorized project operator after
explicit authorization to create the owner account. The token is 32 random
bytes, stored as a SHA-256 digest only, expires within 24 hours and can be
consumed once. Deliver the URL fragment only to the intended owner through
their private conversation. The URL fragment is removed immediately, never
sent as a query parameter. Do not publish or log it.

The recipient chooses a passphrase (15–128 characters) and enrolls a randomly
generated SHA256-TOTP seed directly on VelCenter. The native Worker checks
the current six-digit code, encrypts the seed with the dedicated primary
key, and submits the HMAC-prehashed passphrase to PostgreSQL bcrypt12.
The transaction creates a new owner UUID, the dedicated operator grant and
credential, atomically consumes the invitation, and records the enrollment
counter so the same MFA code cannot log in. The owner subsequently signs in
normally with a fresh code. There is no automatic permission grant for product
review, no email password reset, no credential delivery through chat, and no
existing customer/seller/staff account is linked or promoted.

The appointment is an independent, owner-authorized private invitation;
the email is a login identifier, NOT mailbox ownership proof.
`email_verified_at` remains NULL. Only the exact consumed invite UUID, role
owner and email label qualify under the additional primary operator proof.
Other staff retain the original verified-email/MFA path. Disabling an
invitation is irreversible and revokes its sessions/challenges.

Migration 0062 is additive/closed by default; the runtime cannot create
invitations or directly read/update identity tables. Grant only the two new
owner enrollment RPCs and existing primary authentication RPCs to
`velnox_center_primary_runtime` (NOINHERIT, no membership/DDL/raw table access).
The private Center Worker requires both CENTER_PRIMARY_ENABLED and
CENTER_PRIMARY_OWNER_ENROLLMENT_ENABLED; independent primary marker, DB
credential, encryption/rate/pepper secrets, exact allowlisted owner email.
Do not reuse QA keys or owner database URL. Verify the actual Pages origin and
private Worker binding; do not expose workers.dev or previews. Keep primary
features explicitly gated. After enrollment, disable the invitation feature
and revoke its two RPC grants; retain the consumed proof for normal MFA.

Tests: both disposable PostgreSQL lineages, existing verified staff/QA
regressions, one-use claim race, wrong owner/code, gate off, no email
verification fabrication, replay and revoke, real-built browser form without
secret storage and responsive widths. Deployment and human enrollment must
be confirmed separately.
