# Buyer inbox parity and operation ordering

25 Dec 2026. Preserve original portals and native app design.

- VelShop web exposes the existing primary-account dismissal endpoints for
  individual notifications and clearing the inbox. Clearing requires explicit
  confirmation in the UI; it affects notifications, not messages or orders.
- Web loads the authoritative owner-scoped inbox after each confirmed mutation;
  duplicate/overlapping actions are disabled and failed mutations display an
  error without pretending to have succeeded. No new permission or API.
- Native Android originally provided a delete callback without a visible
  per-item control. The control is now visible, and reads, dismissals and
  refresh are serialized within the account-scoped state. Existing owner fences
  remain; failure with visible rows provides retry instead of hiding the error.
- Flutter keeps the existing owner-scoped bridge, validates notification rows,
  avoids rendering a missing message as literal 'null', provides a retry and
  explains what clearing the inbox means.
- These are in-app inbox operations backed by existing Neon RPCs. Firebase push,
  external email/SMS and real paid-order delivery are not enabled by this change.

Tests: the compiled web fixture covers the original widths 320/390/768/1440,
server confirmation, failed dismissal, clear confirmation/cancel, and wrong
owner rejection. Native and Flutter regression tests cover action serialization,
wrong account, malformed rows and retry. Human signed-in production tests remain
separate from these fixtures.
