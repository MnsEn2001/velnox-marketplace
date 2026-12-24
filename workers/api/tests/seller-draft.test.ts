import { describe, expect, test } from "bun:test";
import { sellerDraftSchema, SellerDraftService } from "../src/modules/sellers/seller-draft.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";

const actor = { sub: crypto.randomUUID(), role: "seller" };
const shop = crypto.randomUUID();
const valid = { categoryId: crypto.randomUUID(), name: "สินค้า", priceBaht: 120, totalQuantity: 7 };

describe("seller draft validation", () => {
  test("whole THB and stock only; no implicit conversions or client-controlled ownership/status/media", () => {
    expect(sellerDraftSchema.parse(valid).description).toBe("");
    expect(sellerDraftSchema.safeParse({ ...valid, categoryId: "00000000-0000-0000-0000-000000000001" }).success).toBe(true);
    expect(sellerDraftSchema.safeParse({ ...valid, originalPriceBaht: 120 }).success).toBe(true);
    for (const change of [
      { priceBaht: 0 }, { priceBaht: -10 }, { priceBaht: 120.01 }, { priceBaht: "120" },
      { priceBaht: NaN }, { priceBaht: Infinity }, { priceBaht: Number.MAX_SAFE_INTEGER },
      { totalQuantity: -1 }, { totalQuantity: 2.5 }, { totalQuantity: "7" }, { totalQuantity: 1_000_001 },
      { originalPriceBaht: 119 }, { originalPriceBaht: 120.01 },
      { categoryId: "invalid" }, { name: " " }, { name: "a".repeat(161) }, { description: "x".repeat(4001) },
      { shopId: shop }, { sellerId: actor.sub }, { status: "published" },
      { currency: "USD" }, { reservedQuantity: 2 }, { images: ["https://external.invalid/file"] },
      { primaryImageUrl: "https://external.invalid/file" }, { variants: [] }, { id: crypto.randomUUID() },
    ]) {
      expect(sellerDraftSchema.safeParse({ ...valid, ...change }).success).toBe(false);
    }
  });

  test("invalid role, actor, target or body cannot reach the database", async () => {
    let queries = 0;
    const db: IDatabaseClient = {
      async query<T>() { queries++; return { rows: [] as T[], rowCount: 0 }; },
      async transaction<T>() { throw Error("Draft writer is a single atomic SQL statement"); },
    };
    const service = new SellerDraftService(db);
    await expect(service.create({ ...actor, role: "owner" }, shop, valid)).rejects.toMatchObject({ status: 403 });
    await expect(service.create({ ...actor, sub: "fake" }, shop, valid)).rejects.toMatchObject({ status: 403 });
    await expect(service.create(actor, "invalid", valid)).rejects.toMatchObject({ status: 400 });
    await expect(service.create(actor, shop, { ...valid, status: "published" })).rejects.toMatchObject({ status: 400 });
    expect(queries).toBe(0);
    await expect(service.create(actor, shop, valid)).rejects.toMatchObject({ status: 403 });
    expect(queries).toBe(1);
  });
});
