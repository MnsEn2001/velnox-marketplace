# VelShop — post-Google registration account usability and order history

Baseline: `173d4f30a0caf077bae94103b7e472bd16d0e81d` (Google registration candidate already verified and deployed separately).

## Concrete buyer gaps addressed
- Google-created buyers arrive on Home after sign-in. Profile and Settings did not guide them to the already existing account-linking and seller-enrollment route. Added clear links to the actual account management and sign-in-method sections; no new simulated provider controls.
- Google-only accounts have no user-known Velnox password, but the password-change and password-required revoke-other-sessions forms were presented to them. The buyer reads the existing Google status endpoint between owner-confirmed `/me` reads, displays the actual provider state and offers a retry if unavailable, preserves existing server-gated password UI for ordinary accounts, and shows read-only session counts and honest limitations for verified Google-only accounts. Confirmed session mismatch clears private account fields and password/session controls. No password enrollment/recovery or Google re-auth alternative has been invented.
- Account email field wraps long addresses, editable input and save controls remain responsive, and fields cannot be edited while profile-save is in flight.
- Order list reads are bounded with a 15-second timeout. Temporary pagination transport/429/5xx errors can keep already-confirmed rows only if a fresh `/me` confirms the same buyer; 401/403/409, invalid response or mismatched owner still fail closed. Explicit retry handles unavailable initial loads.
- Order history filter and search survive details, tracking and browser back navigation. The search text is kept in owner-bound local navigation state, never placed in the URL. Different owners never inherit prior search text.
- Order snapshot thumbnails use only the existing canonical VelShop product-media endpoint; inaccessible/removed media and arbitrary remote URLs get a package placeholder. No remote tracking or invented product media.

## Tests
- `scripts/verify-primary-account-login-method-browser.cjs`: actual compiled buyer entry points with intercepted fixture auth/commerce. Tests Google-only state, real account route, current password capability, linked and unlinked Google accounts, provider outage/malformed response, stale cookie, responsive long email, and zero writes.
- `scripts/verify-primary-buyer-orders-recovery-browser.cjs`: compiled order list/detail/tracking, canonical image rendering and denied external requests, retry after temporary pagination errors, malformed owner/changed cookie, back and history navigation, viewer-specific search state, no writes.
- Both suites target 320/390/768/1440 CSS pixels, with no live accounts or real provider calls.

## Limits
No auth provider source/configuration, database migration, payments, shipping, seller or center UI, shared global styling, or production resources changed. Google-only password enrollment/recovery and Google reauthentication to revoke other sessions remain unimplemented; this change deliberately presents those limits. Real Google callback, account ownership flows, and physical-device acceptance require their own explicitly authorized live verification.
