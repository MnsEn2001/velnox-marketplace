# VelShop cart readiness – 29 December 2026
Source baseline: MnsEn2001/velnox-marketplace main a84959e67844e51124c7d323203634cf2cd0994b.

## Observed code gaps fixed
- A cart could include unavailable/ineligible products and quantities over stock in Select All / Checkout All. Selection now derives only from purchasable lines and is scoped to the active owner. Unavailable rows remain visible with clear status and removal, and over-stock quantities can be reduced to available stock.
- Unknown stock on marketplace payloads fails closed rather than implying 9999 units.
- The mini cart now directs the buyer into explicit item selection. The page sends only selected line IDs; one checkout can still include different shops. The buyer's carrier choices, server-derived final total and Stripe Sandbox-only restrictions remain unchanged.
- The quantity/remove operations remain owner-scoped. Cart carries a pending-write indicator, preventing checkout before writes return and preventing rapid duplicate UI actions. Malformed success or rejected writes require read-back and explicit refresh, with an honest warning instead of a false receipt.
- The full-cart checkout URL also fails closed if a selected line is invalid or over the aggregate unit cap.
- 44 px touch actions, responsive row layout, and clear subtotal without delivery.

## Verification
Tests use the actual built application in Chromium at 320, 390, 768 and 1440 CSS pixels. All account/cart/delivery calls intercepted with synthetic fixtures; no real account, cart, database, carrier or Stripe transaction. See scripts/verify-buyer-cart-readiness-browser.cjs. Existing cart confirmation, commerce owner and delivery browser regressions were also run successfully. Production authenticated behavior and deployment are not verified in this isolated task.
