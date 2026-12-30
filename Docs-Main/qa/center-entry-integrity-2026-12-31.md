# VelCenter staff/owner entry integrity — 2026-12-31

## Scope and findings

The canonical staff route already requires a server-confirmed, MFA-qualified actor. This change addresses missing readback and unusable recovery paths without changing the API, increasing privileges, or enabling unavailable business modules.

- Canonical invitation fragments are captured in memory and removed from the address bar before initial monitoring/router rendering. Malformed invitations show the explicit invalid state instead of an unrelated staff login. A new invitation opened in an already-open authentication tab is handled, with its fragment removed; reopening the same invitation preserves that component's existing key. No token, setup seed or password is saved to browser storage.
- Invitation checks have a bounded 15-second deadline and manual retry. After a rejected or ambiguous enrollment response, the same invitation must be checked before another submission. If still valid, its original key and password draft are retained in memory; if invalid/consumed/expired, setup cannot write again, and staff sign-in is available using the previously enrolled authenticator. Successful enrollment removes setup key and password from the form. No automatic submission retry.
- Setup and staff login accept pasted six-digit codes with spaces/hyphens, without truncating a longer value. Invalid paste clears the field. Password length and mismatch are explicit; reveal controls reset after a submission. The existing new-invitation SHA-1 TOTP preflight, otpauth algorithm, six-digit/30-second contract and exact request body are preserved. Existing enrolled staff SHA-1/SHA-256 proofs remain server-selected; the UI does not guess an algorithm or bypass MFA.
- Staff login validates the MFA actor from the immediate login response and its cookie readback against the submitted email and exact actor ID/role. Unknown or unavailable results permit an explicit read-only session check rather than forcing a code replay. A different account or role cannot open business data under the submitted identity. A missing session requires a fresh password and authenticator code. Staff setup tips explain automatic device time, existing authenticator entries and that lost keys must be recovered through the administrator.
- All pages retain current Velnox colors/icons, role and capability guards. No backend schema, grants, live credentials, test billing/payment flags, provider configuration, or unsupported business capabilities change.

## Evidence

- TypeScript and compiled canonical Vite build passed.
- `scripts/verify-center-entry-browser.cjs` passed the actual compiled UI at 320 / 390 / 768 / 1440 CSS pixels, with all network requests intercepted. It checks malformed and same-tab invitation navigation, early hash removal, transient retry, exact one-use key retention and body, consumed-invite blocking, password validation and code paste, 403 rejection, wrong account/role denial, explicit read-only login recovery, and no horizontal overflow; a simulated stalled invitation request verifies the 15-second deadline.
- Updated original `verify-center-owner-enrollment-browser.cjs` covers the existing wrong-code/403/no-storage/valid-body flow and now requires the manual invitation status read before retry. Independent existing Worker TOTP algorithm-binding tests pass for SHA-1 and SHA-256 (2/2).
- Real compiled fixture screenshots were visually reviewed at 320px and desktop; fixture secrets are not production credentials. No production accounts, owner invitation, database/customer changes, live OAuth, or payment operation was performed.

## Remaining release gates

Owner/staff session behavior with actual production credentials and authenticator apps still needs owner-authorized testing. The current portal has only the enabled overview/customer support/order support modules; product moderation and carrier tariffs must remain unavailable until their backend grants, provider/data prerequisites and runtime flags are verified. Do not use UI changes as evidence of an enabled backend capability.
