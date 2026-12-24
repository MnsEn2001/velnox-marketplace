#!/usr/bin/env bash
# Local schema-only QA; no configured or cloud database is contacted.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
pgbin="${VELNOX_QA_PG_BIN:?Set to PostgreSQL bin directory}"
test -x "$pgbin/initdb" && test -x "$pgbin/pg_ctl"
work="$(mktemp -d)"
active=0
cleanup() {
  local rc=$?
  trap - EXIT
  if ((active)); then "$pgbin/pg_ctl" -D "$work/pg" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
unset DATABASE_URL TEST_DATABASE_URL DATABASE_URL_POOLED PGSERVICE PGOPTIONS PGPASSWORD PGPASSFILE
port="$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
"$pgbin/initdb" -D "$work/pg" -U velnox_qa -A trust --encoding=UTF8 --locale=C >/dev/null
"$pgbin/pg_ctl" -D "$work/pg" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $port -k ''" -w start >/dev/null
active=1
node_modules/.bin/esbuild workers/api/src/routes/primary-chat.ts --bundle --platform=node --format=cjs --outfile="$work/chat.cjs" >/dev/null
node_modules/.bin/esbuild workers/api/src/routes/primary-buyer-notifications.ts --bundle --platform=node --format=cjs --outfile="$work/notifications.cjs" >/dev/null
node_modules/.bin/esbuild workers/api/src/routes/primary-seller-notifications.ts --bundle --platform=node --format=cjs --outfile="$work/seller-notifications.cjs" >/dev/null
VELNOX_QA_SELLER_NOTIFICATION_BUNDLE="$work/seller-notifications.cjs" VELNOX_QA_NOTIFICATION_BUNDLE="$work/notifications.cjs" VELNOX_QA_CHAT_BUNDLE="$work/chat.cjs" VELNOX_QA_DISPOSABLE_CLUSTER=1 VELNOX_QA_LOCAL_PG_PORT="$port" node workers/api/tests/primary-chat-postgres.cjs
