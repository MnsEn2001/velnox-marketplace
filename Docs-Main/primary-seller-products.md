# Primary seller catalog

Migration 0038 follows the primary marketplace account/schema series and the
existing 0013 product review policy. It writes to the real `public.products`
owned by the real seller through an active `public.shops` row. It does not
create a second catalog, modify KYC, or enable payment, payout or dispatch.

Private canonical Pages API (existing VelSeller host-only seller cookie):

| Method and path (relative to `/api/auth/provisional-seller`) | Input |
| --- | --- |
| GET `/categories` | No payload; up to 300 active categories |
| GET `/products` | No payload; up to 200 products from owned active shops |
| POST `/shops/:shopId/drafts` | `{categoryId,name,description,priceBaht,originalPriceBaht?,totalQuantity}` |
| PATCH `/products/:productId/stock` | `{totalQuantity}` |
| POST `/products/:productId/submit-review` | No body |

Return envelope is `{success:true,data:…}`. Draft and stock forms use whole
THB inputs (stored as integer satang); the product view has `id, shopId, name,
description, slug, categoryId, categorySlug, status, currency, price,
originalPrice, inventory:{quantity,reservedQuantity,available}`. Return 201 for
a new draft and 200 for successful stock or review transitions. Inactive shops,
expired/revoked seller sessions, different surfaces and other sellers do not
grant access. The server never accepts a publication status from a client.

The stock edit covers simple products only; variant stock, image uploads,
deletions, publishing, after-submission editing and moderation are not part of
this API. It checks reserved quantities against the new total under a product
row lock. Review is strictly `draft -> pending_review`, not publish.

Keep `PRIMARY_SELLER_PRODUCTS_ENABLED=1` off until 0038, Pages bindings and
permissions have been applied and checked. Existing primary marketplace and
seller-web auth flags must also be set. Grant the canonical seller runtime
role execution of only these new RPCs (plus already approved auth functions):

- `velnox_marketplace_auth.seller_products(text)`
- `velnox_marketplace_auth.seller_product_categories(text)`
- `velnox_marketplace_auth.seller_product_draft(text,uuid,uuid,text,text,bigint,bigint,int)`
- `velnox_marketplace_auth.seller_product_change(text,uuid,text,int)`

Do not grant direct mutation permissions on primary products or enable the
unsafe legacy caught-off route. The catalog record remains draft/pending until
an independent moderation path approves it.

Run `scripts/verify-primary-seller-products.sh` with
`VELNOX_QA_PG_BIN` and, if needed, `VELNOX_PROVISIONAL_PG_MODULE` to exercise the
actual Pages gateway and Hono against a newly created loopback database only.
