# VelCenter prelaunch overview (read-only)

The existing isolated Center MFA login supports a narrow administrator/owner overview via
`GET https://velcenter.pages.dev/api/center-qa/overview`, only through its same-origin Pages service binding. The route uses the existing Center cookie and reauthenticates against current database session, role, credential version, expiry, revocation and QA marker. The SQL function additionally checks the same session hash, role and marker in an aggregate snapshot. Only `admin`, `owner`, `center_admin`, `center_superadmin` can read counts; an authenticated ordinary staff member gets 403. Guest, marketplace/seller cookie and revoked/expired states get 401. No public endpoint, buyer JWT route, extra query parameters, unauthenticated dashboard, or legacy admin API is added.

The response contains only safe integer counts, exact zeroes included, and `scope:"synthetic_prelaunch"`: buyer, seller, verified/pending seller, shop/active shop, product/draft/pending/published product, order/paid order counts. It deliberately counts only reserved invalid-email fixture identities, their seller profiles, shops and products, and orders whose buyer AND shop both belong to that test scope. It excludes real users and cross-scope orders. No names, IDs, emails, contact/address fields, order values, ledger or payment details, document references, or media URLs are returned. Counts are **not** company-wide totals and the UI labels this explicitly. No write or mutation routes are exposed.

## Deployment prerequisites

- Apply the identical additive migration `0022_center_qa_overview.sql` from the correct schema lineage on the approved marked QA primary branch, only once, after verifying existing staff and marketplace tables and QA marker. It creates a STABLE SECURITY DEFINER function with static SQL and fixed search path, revoking PUBLIC EXECUTE. Migration is not a grant.
- As approved database owner, grant function EXECUTE only to the exact existing dedicated Centre scoped runtime login:
  ```sql
  GRANT EXECUTE ON FUNCTION public.center_qa_overview(text,text) TO velnox_center_qa_runtime;
  ```
  Confirm actual role name first. Do not grant direct SELECT or UPDATE on `products`, `orders`, `shops`, `sellers`, customer contact fields, or other commerce tables. This is an existing trusted backend runtime (already holds session metadata), not a client DB API.
- Deploy the new existing private Worker entry `center-qa.ts` and matching Pages gateway on canonical VelCenter branch, preserving Workers.dev/preview off and existing dedicated service binding. No extra secrets, environment flag changes, roles, provider subscriptions or infrastructure required. No global admin session or new public UI shell.
- Auth panel renders new overview card for scoped role only, using the original card style and same-origin cookie transport; no localStorage, explicit refresh, 401 returns to sign-in, no false zeroes on failed API. Existing staff card retains no-management access. Other tabs remain disabled until their individual acceptance checks.

## Evidence

Disposable loopback PostgreSQL: machine-credential mode HTTP integration passed both clean and Worker migration lineages; confirms 12 exact aggregates, role/marker/session recheck, admin and owner positive, staff/customer/seller/guest and revoked sessions denied, same-origin/method/query and cookie constraints, synthetic scope excludes live-like fixtures and cross-scope orders, no runtime raw products/orders reads, gateway strips extras and rejects invalid counts. UI unit tests cover exact zeroes, labels, role gating and invalid aggregate responses. Worker and VelCenter TypeScript checks pass. No live DB or API modified or whole-system readiness asserted by these local tests.
