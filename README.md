# Velnox Marketplace

Multi-vendor marketplace built on the original Velnox design system with a shared Neon PostgreSQL backend. The live web portals are **prelaunch**: existing test listings and Stripe Sandbox are not actual commerce.

## Source of truth and live surfaces

Repository: [MnsEn2001/velnox-marketplace](https://github.com/MnsEn2001/velnox-marketplace). The former `MnsEn2001/velnox` repository is not this marketplace and must not be changed for Velnox tasks.

| Surface | Source | Current host |
|---|---|---|
| VelShop (buyer) | `apps/velshop` | [velshop.pages.dev](https://velshop.pages.dev) |
| VelSeller (merchant) | `apps/velseller` | [velseller.pages.dev](https://velseller.pages.dev) |
| VelCenter (company) | `apps/velcenter` | [velcenter.pages.dev](https://velcenter.pages.dev) |
| Public API | `platform/edge` and existing Worker services | Cloudflare Workers |
| Native Android | `velnox-mobile` (Kotlin/Compose) | signed APK, package `com.velnox.app` |
| Cross-platform Android/iOS | `apps/velshop-flutter` | Flutter preview and iOS simulator CI |

The three Pages sites build original React/Vite frontend code from `deploy-original-ui`. `main` is the development source and CI branch. The corporate Vite app, older Express backend, and Next.js prototype remain in the tree; they are not canonical production deployments. No custom domain, Vercel or Render production deployment is assumed.

## Architecture and operating rules

- React 19, TypeScript, Vite 7, Tailwind 4, Radix/shadcn, Lucide and the original Velnox theme. Thai, English, Burmese.
- Cloudflare Pages and Pages Functions serve frontend and first-party authentication gateways; Cloudflare Worker services handle public catalog and scoped APIs. The existing identity, seller and Center routes retain independent authorization boundaries and MFA.
- Neon PostgreSQL is the common data source; schema migrations have distinct clean/Worker lineages. See [database lineage guidance](database/SCHEMA-LINEAGES.md). Never apply a different lineage over a populated database.
- Private Cloudflare R2 `velnox-storage` holds media. Do not embed storage credentials or secrets in VITE variables. User-uploaded objects require ownership and content validation.
- Native mobile login and browser login use the same account system without replacing native mobile login with the browser.
- Buyer chooses shipping for each shop. One payment covering multiple shops is a hard requirement. Stripe Sandbox is the only authorized payment environment; do not create real payments, shipments or payouts from test data.
- Auth and provider availability are server capability-based. Do not claim Google sign-in, live services or unavailable functionality is enabled. The Android release signing identity and package must remain stable; iPhone distribution needs an Apple signing account.
- No new paid resources, carrier contacts or video/live activation without the owner's decision.

## Development

Install dependencies with Bun. Local fixture browser tests must not be used as production deployments.

```bash
bun install
bun run dev:velshop
bun run dev:velseller
bun run dev:velcenter
bun run typecheck
bun run worker:test
# Isolated compiled-browser suites; requires Playwright and Chromium
bash scripts/verify-marketplace-journeys.sh
# Expanded isolated regression suite
bash scripts/verify-marketplace-journeys.sh --full
```

`bun run db:mvp` is a read-only release-readiness audit. Use only an explicitly authorized database connection, never expose its credentials. Migration testing uses a disposable database with the correct lineage. GitHub Actions verifies portal journeys, native Android, and Flutter previews; a successful unit or fixture test does not prove real provider acceptance or device installation.

## Documentation

- [Production MVP release gates](Docs-Main/architecture/mvp-production-launch.md)
- [Marketplace reference benchmark and route inventory](Docs-Main/qa/marketplace-benchmark-2026-12-27.md)
- [Latest product and purchase UI review](Docs-Main/qa/product-purchase-ui-2026-12-29.md)
- [Database schema lineages](database/SCHEMA-LINEAGES.md)
- [Buyer-selected delivery](Docs-Main/architecture/buyer-selected-delivery.md)
- [Sandbox payment contract](Docs-Main/architecture/primary-marketplace-payment-test-only.md)
- [Native/web parity](Docs-Main/architecture/mobile-web-parity.md)
- Older architecture/deployment documents under `docs/` and legacy components are historical reference; follow the live configuration and the release gates above.
