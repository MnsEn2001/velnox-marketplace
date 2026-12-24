# Buyer QA address/cart RPC boundary (primary-compatible, prelaunch only)

Candidate based on main `5d098e19fc88d279335b3a636dde8285203d90b6`.
No cloud migration, table grant, real payment, OTP/email or primary-data change
was performed in this implementation/testing. Use only the marked, explicitly
approved buyer account in the currently authorized environment.

## Database install and minimum permission contract

Both clean schema lineages through 0011 and the existing QA-only
`0006_buyer_profile.sql` are prerequisites. Apply
`database/qa-only/0008_buyer_cart_address.sql` only after the operator verifies
the exact configured database, existing marker, and approved test account.
It creates functions only, no broad table grants or production migrations.
All function PUBLIC EXECUTE is revoked within the same SQL transaction.
Only the DB owner migrates; the Worker operational role gets this exact
function allowlist (replace role identifier with the verified existing
runtime role, do not run the example unreviewed on primary):

```sql
GRANT USAGE ON SCHEMA public TO buyer_cart_runtime;
GRANT EXECUTE ON FUNCTION
 public.buyer_qa_addresses(text,uuid,uuid,text),
 public.buyer_qa_address_create(text,uuid,uuid,text,jsonb),
 public.buyer_qa_address_update(text,uuid,uuid,text,uuid,jsonb),
 public.buyer_qa_address_delete(text,uuid,uuid,text,uuid),
 public.buyer_qa_cart(text,uuid,uuid,text),
 public.buyer_qa_cart_add(text,uuid,uuid,text,uuid,uuid,int),
 public.buyer_qa_cart_quantity(text,uuid,uuid,text,uuid,int),
 public.buyer_qa_cart_remove(text,uuid,uuid,text,uuid)
TO buyer_cart_runtime;
```

Do NOT grant EXECUTE to `buyer_qa_address_write`, `buyer_qa_address_json`,
`buyer_qa_cart_increase_ok`, `buyer_qa_active`, `buyer_qa_lock` or any SQL
helper. No SELECT/UPDATE/INSERT/DELETE grant on addresses, carts, cart_items,
products, product_variants, inventory_reservations, orders, payments, users,
refresh_tokens or marker is needed by this module. Existing auth/profile
privileges are separate and are not automatically revoked or expanded here.
SQL functions use SECURITY DEFINER with a pinned pg_catalog search_path and
fully qualified relations. Every RPC receives only the marker, signed JWT
actor and sid, and configured approved email from the trusted private
Worker. Every lookup checks current active customer/session/marker; mutations
lock the current buyer/session then reauthorize to serialize changes. The
SQL role is not a public client and must never be shared with browsers.

## Routing and response contract

Enable `BUYER_QA_CART_ADDRESS_ENABLED=1` only for the authorized
`ENVIRONMENT=qa`, exact `AUTH_QA_EMAIL` plus marker, verified JWT secret
and DB. Cookie-only first-party existing Pages/Worker binding `VELNOX_API`.
No bearer, cross-site mutation, caller supplied ID of another owner, raw
token forwarding or arbitrary route. Existing checkout router exported
instance no longer exposes the old direct-table cart/address implementation;
its previous disposable service fixture explicitly opts into old local-only
cart/address path for separate regression tests, never from an env flag.

Each success wrapper is `{success:true,data:...}`:

* GET /api/buyer-qa/addresses: `data.items` full original AddressRow fields
  (id, label, recipientName, phone, line1, line2, subdistrict, district,
  province, postalCode, country, latitude, longitude, isDefault, createdAt),
  plus testOnly. Original `api.customer.myAddresses` needs unwrap items for
  the bare-array component contract.
* POST /api/buyer-qa/addresses/create: existing full original saveAddress
  shape, optional addressId means update (separate SQL RPC); result
  `data.item`. DELETE /api/buyer-qa/addresses/:id returns deleted. City
  is persisted from district or province and state from province. First
  address defaults; default switches are atomic; deleting default selects
  replacement. Address edits invalidate only unconsumed active quotes;
  deletion is denied while a quote is active, consumed, or order-linked.
  Expired unused quotes can be detached by the existing FK SET NULL.
* GET /api/buyer-qa/cart; POST /cart/add (productId, variantId?, quantity);
  PUT /cart/item/:id (quantity); DELETE /cart/item/:id; legacy QA POST
  /cart/remove (itemId). All GET and successful mutations return
  `data.items` authoritative CartProvider shape (id/productId/variantId/
  variantName/variantSku/productName/unit/priceSnapshot THB number/quantity/
  availableStock/shopId/shopName/productImageUrl/eligible). Mutation also
  returns id/quantity or removed flag. Variant and aggregate product stock
  current, null-variant cart changes serialized; no arbitrary price or user.
  Product is never reserved by cart activity. Unpublished product details
  are not leaked from a preexisting cart. Decreasing/removing is allowed
  even when inventory disappeared or product was unpublished. Cart/address
  each capped to 100; quantity capped 99.

Original shipping/checkout/payment remain separate and disabled. Signing in
does not imply Stripe or carrier readiness. This patch does not reserve
inventory, create an order, or charge anything.

## Verification

`scripts/verify-buyer-qa-cart-address-postgres.sh`: actual PostgreSQL on a
disposable loopback cluster, both migration lineages and existing QA profile
prerequisite. Real first-party gateway and signed JWT, actual dedicated
EXECUTE-only login role with no read access to identity/session or commerce
tables; correct ownership/marker/role/session/revocation; request shape and
cross-origin denial; exact price THB, variant/aggregate stock, concurrent
null variant and address cap, default, historic order/quote guard, no order
writes and no hidden unpublished seller metadata. No external provider.
