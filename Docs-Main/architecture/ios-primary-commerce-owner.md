# iOS primary commerce account boundary

The Flutter iOS surface uses the existing native Swift bridge. All commerce
requests now require the rendered account's UUID, including cart, address,
delivery preview, order reads, and payment-only Sandbox paths. The native
bridge resolves the canonical account using the captured bearer and rejects
a different UUID or changed token before any marketplace operation. Tokens
remain native. Shipping also sends the existing commerce-owner header and
checks the backend owner echo before forwarding a sanitized response.
Flutter rejects absent or mismatched bridge owner identifiers. Cart and
address errors remove previous rows instead of reloading as another account.
The checkout route captures the owner before opening and passes it to its
address editor. All payment gates remain unchanged; this is not payment
activation, real shipping, or an iPhone distribution release.

Verification: Flutter static analyzer clean and 38 tests passed, including
mismatched owner, cart mutation failure without reload, and delivery mismatch
without checkout. macOS simulator compilation is checked separately in CI.
