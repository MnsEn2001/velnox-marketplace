# Primary seller notification inbox
The original seller shop/order/chat headers have a real notification bell. It
reads incoming buyer chat activity, canonical Sandbox-order updates, and
actual product review outcomes for the current selected shop only. No copied
chat content, moderator identity/reason, shipping address or payment data is
returned. Read and dismiss state is persisted separately by seller user and
shop UUID; no business records are deleted. The latest 100 visible activities
in a 90-day window are displayed, with a total unread count. The header
refreshes on open, visible-page polling, and after read/dismiss.

The canonical seller cookie and expected shop header are required at both
gateway and database. Before a mutation the browser rediscovers the current
seller session; the SQL function then pins the exact session and shop owner
and rechecks after locks. Replaced or unrelated shops cannot read or mutate
the old inbox. Migration 0064 is additive and only two specific RPCs may be
granted to the existing scoped runtime. There are no new paid variables,
providers, push services, or order/approval mutations. The existing real
seller and primary order-read gates plus the explicit RPC grants control
readiness. Both disposable PostgreSQL lineages and real-built seller browser
fixtures verify shop isolation, read/dismiss, product moderation and
Sandbox-order activity, invalid echo and responsive widths; actual signed-in
operator tests remain distinct from fixture checks.
