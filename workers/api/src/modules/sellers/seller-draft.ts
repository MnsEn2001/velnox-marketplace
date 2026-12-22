import { z } from "@velnox/validation";
import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError } from "../../core/security/identity-policy.js";
import type { JwtPayload } from "../../core/security/jwt.js";

// PostgreSQL UUID syntax, including the legacy fixed category IDs in 0002
// (which are valid database IDs but not RFC versioned random UUIDs).
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const baht = z.number().int().min(1).max(100_000_000); // Whole THB; exact conversion to stored satang.
export const sellerDraftSchema = z.object({
  categoryId: idSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).default(""),
  priceBaht: baht,
  originalPriceBaht: baht.optional(),
  totalQuantity: z.number().int().min(0).max(1_000_000),
}).strict().refine(value => value.originalPriceBaht === undefined || value.originalPriceBaht >= value.priceBaht, {
  message: "Original price must be at least the current price.",
});

type Actor = Pick<JwtPayload, "sub" | "role">;
type DraftRow = {
  id: string;
  shop_id: string;
  category_id: string;
  name: string;
  slug: string;
  description: string;
  price: number | string;
  original_price: number | string | null;
  total_quantity: number;
  reserved_quantity: number;
  status: "draft";
  currency: "THB";
};

/**
 * Narrow draft writer using the clean split migrations. The authenticated actor
 * must come from server-side session middleware, not from submitted form fields.
 *
 * The route remains closed until dedicated seller identity and narrowly scoped
 * database permissions are reviewed. No media, variants, publication, checkout
 * or stock reservation APIs are enabled by this module.
 */
export class SellerDraftService {
  constructor(private readonly db: IDatabaseClient) {}

  async create(actor: Actor, shopId: string, input: unknown) {
    if (actor.role !== "seller" || !idSchema.safeParse(actor.sub).success) {
      throw identityError(403, "FORBIDDEN", "An approved seller is required.");
    }
    if (!idSchema.safeParse(shopId).success) {
      throw identityError(400, "VALIDATION_ERROR", "Invalid shop id.");
    }
    const parsed = sellerDraftSchema.safeParse(input);
    if (!parsed.success) {
      throw identityError(400, "VALIDATION_ERROR", "Invalid draft product details.");
    }
    const value = parsed.data;
    const productId = crypto.randomUUID();
    // Eligibility is checked in the same SQL statement that creates the product
    // and stock. Share locks serialize concurrent account/shop/category state
    // changes with creation. No read-then-write authorization gap or partial stock.
    // The insert uses only the row selected by authenticated owner + shop id.
    const result = await this.db.query<DraftRow>(`
      WITH eligible AS (
        SELECT sh.id AS shop_id, cat.id AS category_id
        FROM shops sh
        JOIN sellers se ON se.id=sh.seller_id
        JOIN users u ON u.id=se.user_id
        JOIN categories cat ON cat.id=$3
        WHERE u.id=$1 AND sh.id=$2
          AND u.role='seller' AND u.status='active'
          AND se.verification_status='verified' AND sh.status='active'
          AND cat.is_active=TRUE
        FOR SHARE OF sh,se,u,cat
      )
      INSERT INTO products (
        id, shop_id, category_id, name, slug, description, price,
        original_price, currency, total_quantity, reserved_quantity, status,
        images, primary_image_url
      )
      SELECT $4, eligible.shop_id, eligible.category_id, $5, $6, $7, $8,
             $9, 'THB', $10, 0, 'draft', '[]'::jsonb, NULL
      FROM eligible
      RETURNING id,shop_id,category_id,name,slug,description,price,
                original_price,total_quantity,reserved_quantity,status,currency
    `, [
      actor.sub, shopId, value.categoryId, productId, value.name,
      `draft-${productId}`, value.description, value.priceBaht * 100,
      value.originalPriceBaht === undefined ? null : value.originalPriceBaht * 100,
      value.totalQuantity,
    ]);
    if (result.rowCount !== 1 || !result.rows[0]) {
      // Do not reveal whether a selected shop belongs to another owner.
      throw identityError(403, "FORBIDDEN", "Shop or category is not eligible for this draft.");
    }
    const row = result.rows[0];
    return {
      id: row.id, shopId: row.shop_id, categoryId: row.category_id, name: row.name,
      slug: row.slug, description: row.description, priceBaht: Number(row.price) / 100,
      originalPriceBaht: row.original_price === null ? null : Number(row.original_price) / 100,
      currency: row.currency, status: row.status,
      inventory: { totalQuantity: row.total_quantity, reservedQuantity: row.reserved_quantity },
    };
  }
}
