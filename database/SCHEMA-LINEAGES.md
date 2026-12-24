# Schema lineage gate

There are three imported paths, not one sequential migration chain:

| SQL path | Verified locally on PostgreSQL 17 | Deployment caution |
| --- | --- | --- |
| `database/clean-migrations/0001–0006` | Fresh schema builds and role compatibility converges | Use one authoritative migration ledger, not the legacy CLI path |
| `workers/api/migrations/0001–0006` | Fresh schema builds; existing Worker `owner` survives 0006; final tables, columns, defaults, constraints and indexes match clean | Do not replay the alternate 0001 against an existing database |
| `database/migrations/0001_initial_schema.sql` | Fresh legacy baseline builds, but its schema differs | The existing `db:migrate` CLI uses this lineage only; do not layer it with the split chains |

The historical 0001 files retain their original IDs and checksums. Both split
chains apply the same additive migration 0006 to retain the Worker lineage's
legacy role labels. The test allows only the pinned historical checksums and
requires all other SQL to be byte-identical. Migration 0006 assumes the prior
split identity migration's named CHECK and should fail, not guess, against a
different schema.

To reproduce against a new loopback PostgreSQL cluster:

```sh
# Install PostgreSQL and node-postgres locally first.
VELNOX_QA_PG_BIN=/path/to/postgres/bin \
  VELNOX_QA_PG_MODULE=/path/to/node_modules/pg \
  bash scripts/verify-schema-lineages.sh
```

This checks SQL execution, catalog structure and role-label behavior. It does
not validate cloud credentials, schema drift on an existing database, role
authorization at the API, payments, or the live catalog projection.
