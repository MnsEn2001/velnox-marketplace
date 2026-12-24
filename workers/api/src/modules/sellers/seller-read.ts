// Scoped reads against the current split PostgreSQL migration lineage.
// Never infer seller approval from the existence of a shop or from a client role.
import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError } from "../../core/security/identity-policy.js";

type Row = {
  id: string;
  userId: string;
  role: string;
  userStatus: string;
  businessName: string;
  verificationStatus: string;
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  shopId: string | null;
  shopName: string | null;
  shopSlug: string | null;
  shopDescription: string | null;
  shopLogo: string | null;
  shopCover: string | null;
  shopStatus: string | null;
  shopCreatedAt: string | null;
  rating: string | number | null;
  reviewCount: number | null;
};
const timestamp = (value: string | null) => value ? new Date(value).getTime() : null;

export class SellerReadService {
  constructor(private readonly db: IDatabaseClient) {}

  async status(userId: string) {
    const result = await this.db.query<Row>(
      `SELECT se.id, se.user_id AS "userId", u.role, u.status AS "userStatus",
              se.business_name AS "businessName",
              se.verification_status AS "verificationStatus",
              se.verification_rejected_reason AS "rejectionReason",
              se.verified_at AS "verifiedAt", se.created_at AS "createdAt", se.updated_at AS "updatedAt",
              sh.id AS "shopId", sh.name AS "shopName", sh.slug AS "shopSlug", sh.description AS "shopDescription",
              sh.logo_url AS "shopLogo", sh.cover_url AS "shopCover", sh.status AS "shopStatus",
              sh.created_at AS "shopCreatedAt", sh.rating, sh.review_count AS "reviewCount"
       FROM sellers se JOIN users u ON u.id=se.user_id
       LEFT JOIN shops sh ON sh.seller_id=se.id
       WHERE se.user_id=$1 ORDER BY sh.created_at, sh.id`, [userId]);
    const first = result.rows[0];
    if (!first) return { sellerAccess: false, data: { isSeller: false, status: "none", shop: null, shops: [], seller: null } };
    const shopRows = result.rows.filter(r => r.shopId !== null);
    const sellerAccess = first.role === "seller" && first.userStatus === "active" &&
      first.verificationStatus === "verified" && shopRows.some(r => r.shopStatus === "active");
    const status = sellerAccess ? "approved"
      : first.userStatus !== "active" || shopRows.some(r => r.shopStatus === "suspended") ? "suspended"
      : first.verificationStatus === "rejected" ? "rejected" : "pending";
    const shops = shopRows.map(r => ({
      id: r.shopId, sellerId: r.id, name: r.shopName, slug: r.shopSlug,
      description: r.shopDescription, logo: r.shopLogo, cover: r.shopCover,
      imageUrl: r.shopLogo, status: r.shopStatus === "inactive" ? "closed" : r.shopStatus,
      rating: r.rating === null ? null : Number(r.rating),
      verificationStatus: r.verificationStatus, currency: "THB",
      createdAt: timestamp(r.shopCreatedAt),
    }));
    const seller = {
      id: first.id, ownerUserId: first.userId, userId: first.userId, name: first.businessName,
      businessName: first.businessName, status, verificationStatus: first.verificationStatus,
      rejectionReason: first.rejectionReason, verifiedAt: timestamp(first.verifiedAt),
      createdAt: timestamp(first.createdAt), updatedAt: timestamp(first.updatedAt),
    };
    return { sellerAccess, data: {
      id: first.id, isSeller: true, status, verificationStatus: first.verificationStatus,
      rejectionReason: first.rejectionReason, shopName: shops[0]?.name ?? null,
      shopSlug: shops[0]?.slug ?? null, shop: shops[0] ?? null, shops, seller,
    } };
  }

  async profile(userId: string) {
    const result = await this.status(userId);
    if (!result.sellerAccess) throw identityError(403, "FORBIDDEN", "Seller approval is required.");
    return result.data;
  }

  async products(userId: string) {
    // Re-evaluate approval, owner, shop state and role inside the data query itself.
    // This is intentionally a separate query from the status check, never trusts
    // an approval cached in the UI. SQL joins also prevent cross-shop leakage.
    await this.profile(userId);
    const result = await this.db.query<any>(
      `SELECT p.id, p.shop_id AS "shopId", se.id AS "sellerId", p.name, p.description, p.slug,
              p.category_id AS "categoryId", cat.slug AS "categorySlug", p.price, p.original_price AS "originalPrice",
              p.currency, p.status, p.total_quantity AS "totalQuantity",
              p.reserved_quantity AS "reservedQuantity", p.created_at AS "createdAt", p.updated_at AS "updatedAt",
              p.images, p.primary_image_url AS "primaryImageUrl", p.rating, p.review_count AS "reviewCount",
              sh.name AS "shopName", sh.slug AS "shopSlug"
       FROM products p JOIN shops sh ON sh.id=p.shop_id JOIN sellers se ON se.id=sh.seller_id
       JOIN users u ON u.id=se.user_id JOIN categories cat ON cat.id=p.category_id
       WHERE se.user_id=$1 AND u.role='seller' AND u.status='active'
         AND se.verification_status='verified' AND sh.status='active'
       ORDER BY p.created_at DESC,p.id LIMIT 500`, [userId]);
    return result.rows.map(p => {
      const price = Number(p.price);
      const compareAtPrice = p.originalPrice === null ? null : Number(p.originalPrice);
      if (!Number.isSafeInteger(price) || (compareAtPrice !== null && !Number.isSafeInteger(compareAtPrice))) {
        throw identityError(503, "UNAVAILABLE", "Product prices unavailable.");
      }
      return {
        id: p.id, shopId: p.shopId, sellerId: p.sellerId, name: p.name, description: p.description, slug: p.slug,
        category: p.categorySlug, categoryId: p.categoryId, categorySlug: p.categorySlug,
        price: price / 100, compareAtPrice: compareAtPrice === null ? null : compareAtPrice / 100,
        currency: p.currency, status: p.status === "delisted" ? "archived" : p.status,
        rejectionReason: null, supplier: null, shopName: p.shopName, shopSlug: p.shopSlug,
        createdAt: timestamp(p.createdAt), updatedAt: timestamp(p.updatedAt),
        rating: Number(p.rating), reviewCount: Number(p.reviewCount), sellerVerificationStatus: "verified",
        // Legacy media metadata has no owner-bound asset IDs. Don't fabricate editable image rows.
        primaryImage: p.primaryImageUrl ? { url: p.primaryImageUrl, displayUrl: p.primaryImageUrl } : null,
        inventory: { productId: p.id, shopId: p.shopId, quantity: p.totalQuantity,
          reservedQuantity: p.reservedQuantity, available: p.totalQuantity - p.reservedQuantity },
      };
    });
  }
}
