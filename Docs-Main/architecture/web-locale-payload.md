# Original web payload: on-demand languages
React/Vite build inspection identified all three dictionaries and locale overrides in VelShop's initial entry. The existing large icon collections are already lazy; the public catalog snapshot (4 root and 4 child categories, no custom icon fields) did not request any whole icon-body collections in the Home or Market run. No change to icon bodies, names, search, or layout was necessary.

The Thai dictionary remains synchronous and is the existing default/fallback. English and Burmese load only when actually selected or stored. Source overrides were split by locale with byte-identical serialized dictionaries compared to the original (Thai 184833 bytes, English 98030, Burmese 216928; no function values). The provider waits for a stored non-default language before showing the application, keeps the current language while another loads, applies only the latest selection, caches loaded dictionaries, and retains a usable screen on network failure. The legacy all-dictionary export remains available for tooling. Dormant Customer Memory no longer creates a browser anonymous ID; no analytics has been enabled or existing storage deleted.

Measured using actual built VelShop assets and the same public-catalog fixture (11 products, 4 root categories). Counts include only JavaScript/CSS requested in a cold/default-Thai browser fixture; gzip is locally estimated compression, not measured network transfer latency. No field Core Web Vitals claims.

| Surface | Before raw | After raw | Before gzip | After gzip |
|---|---:|---:|---:|---:|
| Entry JS | 845535 | 532743 | 218553 | 150971 |
| Home JS/CSS | 1213010 | 900218 | 311100 | 243528 |
| Market JS/CSS | 1234153 | 921361 | 317857 | 250286 |

Verification: matching original serialized locale values, all three TypeScript and Vite builds, compiled browser fixture English/Burmese stored preference each portal, rapid language switch latest wins, cached switch, failed chunk preserves prior locale, 320/390/768/1440, disabled analytics no new browser tracking ID. Script `scripts/verify-lazy-i18n-browser.cjs` reproduces behavioral checks; `scripts/measure-built-web-payload.cjs` takes safe public fixture JSON snapshots.
