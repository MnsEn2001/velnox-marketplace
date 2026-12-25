# Reserved variant availability performance

25 Dec 2026. Repository: MnsEn2001/velnox-marketplace.

The existing cart, shipping preview/review, checkout and product recommendation queries subtract the sum of active inventory reservations for a variant. The actual primary database had indexes for product, order and reservation status/expiry but none for variant ID. With many active reservations the same status lookup was repeated for every variant. Migration 0077 adds one partial covering index for reserved non-null variant IDs, including quantity. It does not alter any row, status, price, stock, inventory lock or checkout permission.

## Local measured result

A fresh disposable PostgreSQL cluster applied each actual schema lineage through 0076. Seeded 2,000 products, 10,000 variants and 100,000 reservation rows (40,000 reserved; 60,000 released). Checked available stock for 100 variants with the same correlated aggregate used by the application. Warmed queries; three EXPLAIN ANALYZE runs before and after, median:

| Lineage | Before | After |
|---|---:|---:|
| Clean | 432.482 ms | 0.398 ms |
| Worker | 439.425 ms | 0.359 ms |

All 100 results remained identical (20 stock minus 4 active reserved = 16). The new plan used the index-only scan for reserved rows. This is a local SQL microbenchmark, not end-to-end latency or production throughput. No live database load test was performed.

Run with a local PostgreSQL binary directory and local node-postgres package:

```sh
VELNOX_QA_PG_BIN=/path/to/bin VELNOX_QA_PG_MODULE=/path/to/pg bash scripts/verify-reserved-variant-index.sh
VELNOX_QA_MIGRATION_LINEAGE=workers/api/migrations VELNOX_QA_PG_BIN=/path/to/bin VELNOX_QA_PG_MODULE=/path/to/pg bash scripts/verify-reserved-variant-index.sh
```

The script creates and removes its own loopback disposable cluster. It does not use an external connection string. The new index is small when no active reservations exist. Prior to production application, confirm migration absent, table small, and apply with a bounded lock timeout. Larger future index deployments should be planned for online creation. Do not enable a payment path or shipping dispatch as part of this migration.
