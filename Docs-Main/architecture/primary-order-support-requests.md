# Primary order support requests
This is the first real request-only workflow for a buyer's cancellation or
return. It does not directly cancel/refund any order, release inventory, issue
a shipment, create payment or imply physical fulfillment. All existing primary
orders use Stripe Sandbox payment; the simulation-only purchase ledger is not
eligible. Cancel can be requested before dispatch for unpaid pending or paid /
processing orders; return only after a paid delivered order. A seller may
acknowledge their exact rendered shop's request, not approve a financial
transaction. A buyer may withdraw; repeat identical requests/acknowledgements
are idempotent; a withdrawn request cannot be reopened by retry. A fixed reason
code prevents unnecessary private notes. Each change makes an immutable audit
event, and no actor ID, address, or payment identifier is exposed in responses.

Migration 0068 has two private tables and one SECURITY DEFINER RPC with exact
owner, session, canonical order provenance and order/record locks. Grant only
RPC EXECUTE to the existing marketplace runtime; no raw table access. Existing
order-read enablement and primary identity must both be true. No additional
Cloudflare paid plan, secrets, Stripe API call, or shipment. Existing original
buyer/seller order detail adds a request card; Android native and iOS Flutter use
the same API with expected account owner transport and actual response checks.
VelCenter processing and actual refund/return fulfillment remain independent
future workflows and must not be enabled by this request-only feature.
