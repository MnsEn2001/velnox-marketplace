# Seller draft submission for moderation (candidate)
The existing approved synthetic seller session can send an own draft to
`pending_review` via same-origin POST
`/api/seller-qa/products/:productId/submit-review` with exactly `{}`.
The private Worker never accepts a submitted role, product state, shop, price,
or direct publication request. A narrowly granted SECURITY DEFINER function
rechecks account/session eligibility under locks, then locks the product and
shop/seller/user/category eligibility. It only changes a valid owned draft
with active category, THB exact whole-baht price, bounded stock, no reserved
stock, and active verified synthetic seller. Foreign, missing, invalid and
already-submitted products all receive the same denial. A successful response
contains id, shopId and pending_review only. Center approval remains a separate
role-authorized state transition.

Apply `database/qa-only/0007_seller_submit_review.sql` after moderation migration
0013. Grant EXECUTE on `velnox_seller_qa.submit_review(text,text,uuid)` to the
dedicated seller runtime and no direct base-table privileges. Deploy together
with the existing private seller worker and Pages gateway (no public Worker URL).

Both split migration lineages passed local real PostgreSQL tests: own draft
transition, simultaneous requests exactly one 200 and one 403, cross-owner and
cross-origin rejection, guest/revoked session denial, inactive category and
already-published rejection, no client-controlled status, restricted DB role.
The pilot UI only renders a submit button for drafts and rereads product status
from real API after success. This is not live proof; no primary write, CAPTCHA,
or deployment was attempted.
