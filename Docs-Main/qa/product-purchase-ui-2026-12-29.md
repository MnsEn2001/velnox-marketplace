# VelShop product and purchase experience — 2026-12-29

## Live baseline
Opened the deployed public product page for [ทดสอบ] แท่นวางโน้ตบุ๊ก. The real catalog returned 590 THB, the standard option and 18 available units. The desktop chooser was bottom-aligned, unit price lacked a currency symbol and two units did not display a subtotal. No authenticated account or payment was used during live inspection.

## Changes
- Keep Velnox branding. Present the title and wishlist side by side, compact the missing-photo fallback on narrow screens, and provide a deterministic back-to-market action.
- Keep the mobile sheet, center the desktop dialog, display product name and selected option, and keep quantity, item subtotal excluding delivery, and the confirm action visible. 44px quantity, close, and option targets.
- Use shared THB formatting: whole prices omit .00; preserve real fractional prices. Do not show a subtotal until the required option resolves to a valid variant.
- Resolve variant selection synchronously, disable missing/out-of-stock options, respect current variant stock and the API quantity cap of 99.
- Share one purchase handler and require its request to finish before another tap. Preserve server confirmation and error handling. Direct Buy Now still uses a read-only display snapshot and does not mutate the cart.
- Differentiate an actual 404/unpublished product from transient load failure and provide retry.
- Keep buyer-selected shipping and the existing server-authoritative checkout. No changes to payment mode, payment API, database, R2, authentication or signed mobile build.

## Verification
The browser suites use compiled application JavaScript and intercepted synthetic responses only. The live baseline above is not authenticated or a proof of payment acceptance.

- VelShop TypeScript and Vite build passed.
- Variant selector passed at 320, 390, 768 and 1440px, including transient failure retry, selected option price, quantity subtotal, deselection, unavailable stock and dialog viewport bounds.
- Cart confirmation passed all four widths: stock rejection, malformed 200 response, delayed authoritative success, disabled duplicate add while pending, and no false confirmation.
- Buyer journey passed all four widths: product/recommendation, review fail-closed, order/track/payment, owner mismatch, cancelled status and help.
- Delivery suite passed with buyer-selected rate, exact server totals, explicit test-only payment consent, same request ID on ambiguous issue and reload, and no unintended commerce mutations.
- Screenshots reviewed on narrow phone and desktop. Synthetic data did not reach production.
