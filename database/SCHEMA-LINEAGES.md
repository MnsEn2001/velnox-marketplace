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

## Primary database operations

`db:smoke` and `db:consistency` now run bounded read-only queries against an
explicit `DATABASE_URL` using the workspace PostgreSQL driver. They report
failure counts, not customer records, identifiers, passwords or connection URLs.
The consistency command first requires the primary schema and its safety guards.
Both return nonzero for missing configuration, a database error, missing
required objects, disabled guards, invalid reservation index, or inconsistent
stock/payment boundaries. They do not repair or mutate data, prove payment
provider readiness, or validate actual buyer/seller/admin login.

```sh
# Set DATABASE_URL securely outside the source code; do not commit it.
bun run db:smoke
bun run db:consistency
# Fully disposable localhost fixture for clean, Worker and legacy lineages:
VELNOX_QA_PG_BIN=/path/to/postgres/bin \
  VELNOX_QA_PG_MODULE=/path/to/node_modules/pg \
  bash scripts/verify-primary-audit.sh
```

The legacy CLI commands `db:status`, `db:check` and `db:migrate` are **not**
the primary migration mechanism. Status and check no longer create a ledger;
check fails when pending migrations exist, and both refuse an untracked or
recognizable primary schema. Use `db:check-files` for an offline legacy file
inventory. Only a deliberately selected dedicated legacy database can be
migrated with `VELNOX_LEGACY_MIGRATION_CONFIRM=1`; the CLI verifies the existing
ledger, refuses split/untracked schemas and uses a single pinned connection with
an advisory lock. Remote database connections require certificate verification.
For an existing primary Neon database, follow the reviewed split lineage and
deployment procedure, never the legacy CLI.
