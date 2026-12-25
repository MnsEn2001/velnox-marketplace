# Buy again from primary order history

VelShop order details and Android/iOS native order screens can add the original order's product/variant quantities to the current primary cart. Only an owned canonical primary marketplace order in a final or confirmed state is eligible; unpaid pending orders are not duplicated. Stripe Sandbox test-purchase ledger receipts are not fulfillment orders and are not reclassified.

The operation revalidates current published product, shop, seller, variant and aggregate stock. No old price, carrier, discount, payment or address is copied; the cart displays current prices and the buyer chooses delivery again. If any line cannot be added, no lines are added. A deleted historical variant is never replaced with a default. This is an explicit cart-only action, not a purchase or stock reservation.

The exact authenticated web/mobile owner and client-generated request UUID fence the operation. Retrying the same operation returns its previous receipt without adding again. A different order with the same request UUID is rejected. Requests are limited to 20 successful reorders per account per rolling 24 hours. A receipt is not a statement about what remains in a subsequently changed cart.

Migration 0075 exists in both lineages; grant only the exact `velnox_marketplace_auth.primary_order_reorder(text,text,uuid,uuid,uuid)` RPC to the existing buyer runtime after CI and scoped disposable PostgreSQL validation. Never grant the reorder receipt table directly. Gateway requires same-origin cookie or native bearer, exact owner and exact order/request IDs, and projects only a cart-only receipt. No seller access or actual financial/fulfillment operation.
