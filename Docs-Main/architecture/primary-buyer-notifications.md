# Primary buyer notification center
The original VelShop and Android notification UI now reads a real buyer-owned
activity inbox; the iOS Flutter surface uses the same native bridge. The inbox
derives from eligible incoming seller messages and canonical primary
Stripe Sandbox order records, not fake notification rows, text copies or
unclassified orders. Order notifications are explicitly marked as test orders.
There is no new real payment, delivery, order status mutation or shipment.

Migration 0063 stores only owner-scoped read/dismiss receipts and two per-owner
watermarks. The 90-day inbox returns the latest 100 visible activities in
descending time order plus the unread total. Reading or dismissing a single
activity requires its current owner; read/dismiss all affects only the acting
owner and marks activity up to the server timestamp. New messages remain
unread. Dismissal hides an activity without deleting the original order/chat.
The read model does not expose message bodies, addresses or payment fields.

Use only scoped RPC grants for buyer_notifications_list(text,text,uuid) and
buyer_notifications_change(text,text,uuid,text,uuid); no raw table grants. The
existing gateway/Worker require the canonical cookie or native bearer and
exact rendered owner header, and verify the response owner. The feature is
gated by the existing PRIMARY_BUYER_CART_ADDRESS_ENABLED and scoped RPC grants.
The optional PRIMARY_BUYER_NOTIFICATIONS_ENABLED=0 can disable it in test
environments; production stays within the Workers Free binding limit. Android uses the existing
session fence and owner-keyed state; the browser and iOS reject stale owners.
The header bell refreshes when opened or when the page becomes visible and
polls visible primary sessions every 30 seconds. This is an in-app inbox,
not FCM push, WebSocket delivery or the seller/Center notification center.

Verify both PostgreSQL schema lineages (chat, primary checkout, no cross-owner,
read/dismiss, null credentials and new message), original compiled browser
screens, Android JVM tests and Flutter widget tests. Actual authenticated
real-device tests still require a signed-in human account.
