#!/usr/bin/env bash
# Builds the actual three Vite portals with the local browser-fixture config.
# Never publish these dist files: this test config contains a fake Sitekey,
# and the browser scripts intercept all API requests. Production Pages builds
# from the GitHub production branch and configured deployment variables.
set -euo pipefail
cd "$(dirname "$0")/.."
export VITE_AUTH_SAME_ORIGIN=1
export VITE_AUTH_QA_ONLY=1
export VITE_PORTAL_QA_AUTH=1
export VITE_TURNSTILE_SITE_KEY=0x4AAAAAAAFixtureUiTestOnly
for portal in velshop velseller velcenter; do
  bun --filter "@velnox/$portal" typecheck
  bun --filter "@velnox/$portal" build
done
for test in \
  verify-ui-entry-points-browser.cjs \
  verify-shop-workspace-20261227.cjs \
  verify-seller-workspace-20261227.cjs \
  verify-center-workspace-20261227.cjs; do
  node "scripts/$test"
done
