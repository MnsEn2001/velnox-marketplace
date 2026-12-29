#!/usr/bin/env bash
# Runs the actual built portal JS through fully intercepted synthetic sessions.
# Never deploy the fixture dist directories. No actual authentication, payment,
# shipment or external-provider call is made by the browser regression suite.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
export VITE_AUTH_SAME_ORIGIN=1 VITE_AUTH_QA_ONLY=1 VITE_PORTAL_QA_AUTH=1
export VITE_TURNSTILE_SITE_KEY=0x4AAAAAAAFixtureUiTestOnly
export VELNOX_PLAYWRIGHT_MODULE="${VELNOX_PLAYWRIGHT_MODULE:-${PLAYWRIGHT_MODULE:-playwright}}"
export VELNOX_CHROMIUM="${VELNOX_CHROMIUM:-${CHROMIUM_EXECUTABLE:-}}"
for portal in velshop velseller velcenter; do
  bun --filter "@velnox/$portal" typecheck || exit 1
  bun --filter "@velnox/$portal" build || exit 1
  # No private/prelaunch entry should be indexable, even with JS disabled.
  grep -q 'name="robots" content="noindex, nofollow"' "apps/$portal/dist/index.html" || exit 1
  if grep -Eiq '^[[:space:]]*Sitemap:|velnox\.com' "apps/$portal/dist/robots.txt" || grep -q '<loc>' "apps/$portal/dist/sitemap.xml"; then
    echo "FAIL prelaunch crawler metadata $portal"; exit 1
  fi
done
tests=(
  verify-ui-entry-points-browser.cjs
  verify-shop-workspace-20261227.cjs
  verify-seller-workspace-20261227.cjs
  verify-center-workspace-20261227.cjs
  verify-shop-journey-20261227.cjs
  verify-buyer-cart-readiness-browser.cjs
  verify-primary-buyer-variants-browser.cjs
  verify-primary-cart-confirmation-browser.cjs
  verify-primary-delivery-browser.cjs
  verify-store-discovery-browser.cjs
  verify-seller-journey-20261227.cjs
  verify-seller-review-preflight-browser.cjs
  verify-center-journey-20261227.cjs
  verify-primary-customer-support-browser.cjs
  verify-primary-notifications-browser.cjs
  verify-primary-wishlist-browser.cjs
)
if [[ "${1:-}" == "--full" ]]; then
  for p in scripts/verify-primary-*-browser.cjs; do
    case "${p##*/}" in verify-primary-notifications-browser.cjs|verify-primary-wishlist-browser.cjs|verify-primary-buyer-variants-browser.cjs|verify-primary-cart-confirmation-browser.cjs|verify-primary-delivery-browser.cjs|verify-primary-customer-support-browser.cjs) continue;; esac
    tests+=("${p##*/}")
  done
  tests+=(verify-center-owner-enrollment-browser.cjs verify-catalog-truth-browser.cjs verify-prelaunch-policy-browser.cjs verify-lazy-i18n-browser.cjs verify-turnstile-retry-browser.cjs verify-seller-turnstile-retry-browser.cjs)
fi
failed=0
for f in "${tests[@]}"; do
  echo "=== $f ==="
  if node "scripts/$f"; then echo "PASS suite $f"; else echo "FAIL suite $f"; failed=$((failed+1)); fi
done
echo "Suite totals: ${#tests[@]} run, $failed failed"
test "$failed" -eq 0
