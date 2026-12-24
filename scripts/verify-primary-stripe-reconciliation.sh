#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
pg="${VELNOX_QA_PG_BIN:?Set VELNOX_QA_PG_BIN}"
work=$(mktemp -d)
active=0
finish() {
  if ((active)); then "$pg/pg_ctl" -D "$work/db" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
}
trap finish EXIT
unset DATABASE_URL TEST_DATABASE_URL DATABASE_URL_POOLED PGOPTIONS PGSERVICE PGPASSFILE PGPASSWORD
port="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
"$pg/initdb" -D "$work/db" -U velnox_qa -A trust --encoding=UTF8 --locale=C >/dev/null
"$pg/pg_ctl" -D "$work/db" -l "$work/server.log" -o "-h 127.0.0.1 -p $port -k ''" -w start >/dev/null
active=1
VELNOX_PROVISIONAL_DISPOSABLE=1 VELNOX_PROVISIONAL_PORT="$port" "${BUN:-bun}" database/tests/primary-stripe-reconciliation-postgres.ts
