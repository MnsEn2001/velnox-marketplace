// Local disposable PostgreSQL only. Never reads a configured DATABASE_URL.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { SellerDraftService } from "../src/modules/sellers/seller-draft.js";
import { createApplication } from "../src/app.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER, "1");
const port = Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const require = createRequire(import.meta.url);
const { Pool } = require(process.env.VELNOX_QA_PG_MODULE!);
const pool = new Pool({ host: "127.0.0.1", port, user: "velnox_qa", database: "postgres", ssl: false });
const db: IDatabaseClient = {
  async query<T>(sql: string, params?: unknown[]) {
    const r = await pool.query(sql, params);
    return { rows: r.rows as T[], rowCount: r.rowCount ?? r.rows.length };
  },
  async transaction<T>() { throw Error("Draft writer is a single atomic SQL statement"); },
};
const categoryId = "00000000-0000-0000-0000-000000000001";
const input = { categoryId, name: "สินค้า QA", priceBaht: 199, originalPriceBaht: 250, totalQuantity: 12 };
const count = async () => Number((await pool.query("SELECT count(*) AS n FROM products")).rows[0].n);
async function seller(role = "seller", verification = "verified", shopStatus = "active", accountStatus = "active") {
  const owner = crypto.randomUUID(), sellerId = crypto.randomUUID(), shopId = crypto.randomUUID();
  // Prelaunch synthetic identities: do not fabricate email verification.
  await pool.query("INSERT INTO users(id,email,role,status) VALUES($1,$2,$3,$4)",
    [owner, owner + "@example.invalid", role, accountStatus]);
  await pool.query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA','individual',$3)",
    [sellerId, owner, verification]);
  await pool.query("INSERT INTO shops(id,seller_id,name,slug,status) VALUES($1,$2,'QA shop',$3,$4)",
    [shopId, sellerId, shopId, shopStatus]);
  return { owner, sellerId, shopId, actor: { sub: owner, role: "seller" } };
}
try {
  for (const dir of ["database/clean-migrations", "workers/api/migrations"]) {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    for (const file of readdirSync(dir).filter(x => x.endsWith(".sql")).sort()) {
      await pool.query(readFileSync(dir + "/" + file, "utf8"));
    }
    const service = new SellerDraftService(db);
    const a = await seller(), b = await seller();
    const before = await count();
    const draft = await service.create(a.actor, a.shopId, input);
    assert.equal(draft.shopId, a.shopId);
    assert.equal(draft.name, input.name);
    assert.equal(draft.slug, "draft-"+draft.id);
    assert.equal(draft.priceBaht, 199);
    assert.equal(draft.originalPriceBaht, 250);
    assert.equal(draft.currency, "THB");
    assert.equal(draft.status, "draft");
    assert.deepEqual(draft.inventory, { totalQuantity: 12, reservedQuantity: 0 });
    const row = (await pool.query("SELECT * FROM products WHERE id=$1", [draft.id])).rows[0];
    assert.equal(row.shop_id, a.shopId);
    assert.equal(row.name, input.name);
    assert.equal(row.slug, "draft-"+draft.id);
    assert.equal(Number(row.price), 19900);
    assert.equal(Number(row.original_price), 25000);
    assert.equal(row.total_quantity, 12);
    assert.equal(row.reserved_quantity, 0);
    assert.equal(row.status, "draft");
    assert.equal(row.currency, "THB");
    assert.deepEqual(row.images, []);
    assert.equal(row.primary_image_url, null);
    assert.equal((await pool.query("SELECT count(*) FROM velnox_marketplace_public_catalog WHERE id=$1", [draft.id])).rows[0].count, "0");
    assert.equal(await count(), before + 1);

    // Cross-owner, missing shop/category, stale JWT role and nonapproved sellers.
    for (const [index, denied] of [
      await seller("customer"), await seller("seller", "pending"), await seller("seller", "rejected"),
      await seller("seller", "verified", "suspended"), await seller("seller", "verified", "inactive"),
      await seller("seller", "verified", "active", "suspended"),
    ].entries()) {
      await assert.rejects(service.create(denied.actor, denied.shopId, input), { status: 403 }, "ineligible owner index "+index);
    }
    await assert.rejects(service.create(a.actor, b.shopId, input), { status: 403 }, "cross owner");
    await assert.rejects(service.create(a.actor, crypto.randomUUID(), input), { status: 403 }, "missing shop");
    await assert.rejects(service.create(a.actor, a.shopId, { ...input, categoryId: crypto.randomUUID() }), { status: 403 }, "missing category");
    await pool.query("UPDATE categories SET is_active=FALSE WHERE id=$1", [categoryId]);
    await assert.rejects(service.create(a.actor, a.shopId, input), { status: 403 }, "inactive category");
    await pool.query("UPDATE categories SET is_active=TRUE WHERE id=$1", [categoryId]);
    assert.equal(await count(), before + 1);

    // A second approved seller legitimately creates only in that seller's own shop.
    const bDraft = await service.create(b.actor, b.shopId, {
      categoryId, name: "QA Zero stock", priceBaht: 1, totalQuantity: 0,
    });
    assert.equal(bDraft.shopId, b.shopId);
    assert.deepEqual(bDraft.inventory, { totalQuantity: 0, reservedQuantity: 0 });
    assert.equal(bDraft.originalPriceBaht, null);

    // A concurrent suspension already holding a row lock wins; create cannot
    // slip between a separate approval read and write. The queued draft fails.
    const locker = await pool.connect();
    try {
      await locker.query("BEGIN");
      await locker.query("UPDATE shops SET status='suspended' WHERE id=$1", [a.shopId]);
      const queued = service.create(a.actor, a.shopId, input).then(value => ({ value }), error => ({ error }));
      const blocked = await Promise.race([
        queued.then(() => false),
        new Promise<boolean>(resolve => setTimeout(() => resolve(true), 70)),
      ]);
      assert.equal(blocked, true, "draft writer waits for competing eligibility mutation");
      await locker.query("COMMIT");
      const denied = await queued;
      assert("error" in denied && denied.error.status === 403);
    } finally {
      await locker.query("ROLLBACK").catch(() => {});
      locker.release();
    }
    assert.equal(await count(), before + 2);
    // SQL failure aborts the single product + stock statement as a whole.
    await pool.query("ALTER TABLE products ADD CONSTRAINT qa_draft_failure CHECK (name <> 'Force test failure') NOT VALID");
    await assert.rejects(service.create(b.actor, b.shopId, { ...input, name: "Force test failure" }), { code: "23514" }, "forced SQL constraint failure");
    assert.equal(await count(), before + 2);

    // No external role/route exposure was added by the pure module.
    const app = createApplication();
    for (const prefix of ["/api/seller", "/api/v1/seller"]) {
      for (const suffix of ["/products", "/products/create-full", "/products/drafts"]) {
        const res = await app.request(prefix + suffix, { method: "POST" }, {
          ENVIRONMENT: "qa", DATABASE_URL: "postgres://never-contacted@127.0.0.1:1/no-db",
        });
        assert.equal(res.status, 503, prefix + suffix);
      }
    }
    console.log("PASS " + dir + ": strict owner and role, draft+stock exact satang and no media, public catalog exclusion, cross-owner/pending/suspended/inactive denial, suspension race and atomic failure, live routes closed");
  }
} finally { await pool.end(); }
