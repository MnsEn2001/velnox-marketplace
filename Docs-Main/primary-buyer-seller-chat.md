# Primary marketplace private text chat

This migration and endpoint contract are **default-off**. They are separate from the legacy customer/seller chat and do not grant access to company/support conversations, message media, presence, push, or WebSockets. The current UI is untouched. Do not turn on a public feature until the original chat screens and mobile clients are integrated and tested with genuine identities.

## API

VelShop browser uses its same-origin cookie on `/api/auth/provisional/commerce/chat/threads`; native apps use the canonical VelShop URL `/api/mobile-auth/provisional/commerce/chat/threads` with their own bearer session. VelSeller uses `/api/auth/provisional-seller/chat/threads` and the seller cookie. No token in query or JSON. GET list and GET `/:threadId/messages` take an optional single UUID `cursor`. POST `/start` (buyer only) accepts `{shopId}`. POST `/:threadId/messages` accepts `{clientId,body}`. Use a stable per-send UUID on retries. Response is `{success:true,data:{...}}`, with newest-first bounded pages and nullable `nextCursor`. The message `own` field is authoritative; only the sender sees its client ID. Treat an unavailable endpoint as an actual error, not an empty chat.

## Security and activation

- Each Pages gateway requires canonical origin and exact session transport; write requests from browser require same-origin Origin. No bearer with cookies, no duplicate auth cookies, no cross-origin writes. The private Worker additionally requires its dedicated service-binding marker and runtime switches. The endpoint is disabled if the caller's database role is too broad or uses a wrong connection.
- Main migration 0048 uses two primary tables and a per-actor lock table. Scope read/write to a current active participant, active shop, verified current owner, account credentials and current session. Former owners and suspended shops cannot use threads; seller cannot inspect another seller. No raw tables or helper functions granted to clients. Each sender has 20 sends/minute and 300/day, with safe replay, and buyer start is constrained to 20 new threads/day. Text only, bounded 4,000 characters / 16,000 UTF-8 bytes; reject invalid bodies.
- When reviewed and ready, configure two distinct server-only restricted Neon roles: `velnox_primary_buyer_chat_runtime` with USAGE on `velnox_marketplace_auth` and EXECUTE on `primary_chat_start(text,text,uuid)`, `primary_chat_buyer_list(text,text,uuid)`, `primary_chat_buyer_read(text,text,uuid,uuid)`, `primary_chat_buyer_send(text,text,uuid,uuid,text)`; `velnox_primary_seller_chat_runtime` with USAGE and EXECUTE on `primary_chat_seller_list(text,uuid)`, `primary_chat_seller_read(text,uuid,uuid)`, `primary_chat_seller_send(text,uuid,uuid,text)`. No direct table access or other chat RPC grants. Store DSNs only as Worker secrets `PRIMARY_BUYER_CHAT_DATABASE_URL`, `PRIMARY_SELLER_CHAT_DATABASE_URL`. These are not created by the migration.
- Worker and VelShop/VelSeller Pages must both explicitly set `PRIMARY_CHAT_ENABLED=1` only after readiness. Keep it absent/0 now. Preserve primary auth and seller auth flags, do not alter legacy sessions or switch to separate data. No changes to VelCenter.

## Verification

Run `node_modules/.bin/tsc --noEmit -p workers/api/tsconfig.json` and Worker Wrangler dry-run. For real disposable PostgreSQL QA, set `VELNOX_QA_PG_BIN` to a local PostgreSQL bin directory and `VELNOX_QA_PG_MODULE` to local node-pg installation, then run `scripts/verify-primary-chat-postgres.sh` and again with `MIGRATION_DIR=workers/api/migrations`. The script has no cloud database access; it starts isolated localhost PostgreSQL, runs migrations exactly, bundles actual Hono route, then calls the actual Pages gateway and Worker route with fixture sessions. Both schema lineages must pass scoped role, replay/concurrency, actor/surface and shop ownership/revocation tests. No production write or user chat was tested.

## Next

Integrate existing VelShop and VelSeller chat UI and native Android/iOS wrappers. Reuse existing UI components; use explicit unavailable state for support, attachments, unread/read receipts and presence until implemented; do not call legacy socket or APIs with primary identity. Implement bounded polling/refresh and cursor pagination, account-switch cancellation, stable idempotency and responsive browser tests before enabling.
