import type { IDatabaseClient } from "../../core/database/db-client.js";
import type { JwtPayload } from "../../core/security/jwt.js";
import { identityError } from "../../core/security/identity-policy.js";
import { z } from "@velnox/validation";

export const productIdSchema = z.string().uuid();
const decisionSchema = z.object({
  productId: productIdSchema.optional(),
  status: z.enum(["approved","published","rejected","delisted"]),
  rejectionReason: z.string().trim().max(1000).optional(),
  reason: z.string().trim().max(1000).optional(),
}).strict();
type Decision = { status:"published"|"delisted"; reason:string|null };
export function parseReviewDecision(input:unknown,productId:string): Decision {
  const value=decisionSchema.safeParse(input);
  if(!value.success || (value.data.productId && value.data.productId!==productId)) throw identityError(400,"VALIDATION_ERROR","Invalid review decision.");
  const status=value.data.status==="approved"||value.data.status==="published"?"published":"delisted";
  const reason=value.data.rejectionReason||value.data.reason||null;
  if(status==="delisted"&&!reason) throw identityError(400,"VALIDATION_ERROR","Rejection reason is required.");
  return {status,reason};
}
const reviewRoles = new Set(["admin","owner","center_admin","center_superadmin"]);
type Actor = Pick<JwtPayload,"sub"|"role">;

export class ProductReviewService {
  constructor(private readonly db: IDatabaseClient){}
  async authorize(tx:IDatabaseClient,actor:Actor){
    if(!reviewRoles.has(actor.role)||!productIdSchema.safeParse(actor.sub).success)throw identityError(403,"FORBIDDEN","Product review requires an authorized administrator.");
    const user=(await tx.query<{id:string;role:string}>(`SELECT id,role FROM users WHERE id=$1 AND status='active' AND email_verified_at IS NOT NULL FOR SHARE`,[actor.sub])).rows[0];
    if(!user||actor.role!==user.role||!reviewRoles.has(user.role))throw identityError(403,"FORBIDDEN","Administrator is no longer authorized.");
  }
  async decide(actor:Actor,id:string,input:unknown) {
    if(!productIdSchema.safeParse(id).success)throw identityError(400,"VALIDATION_ERROR","Invalid product id.");
    const decision=parseReviewDecision(input,id);
    return this.db.transaction(async tx=>{
      await this.authorize(tx,actor);
      const product=(await tx.query<{status:string;shop_status:string;verification_status:string;owner_status:string;category_active:boolean}>(`
        SELECT p.status,sh.status AS shop_status,s.verification_status,u.status AS owner_status,c.is_active AS category_active
        FROM products p JOIN shops sh ON sh.id=p.shop_id JOIN sellers s ON s.id=sh.seller_id JOIN users u ON u.id=s.user_id
        JOIN categories c ON c.id=p.category_id WHERE p.id=$1
        FOR UPDATE OF p FOR SHARE OF sh,s,u,c`,[id])).rows[0];
      if(!product)throw identityError(404,"NOT_FOUND","Product not found.");
      if(product.status!=="pending_review")throw identityError(409,"CONFLICT","Only products awaiting review may be moderated.");
      if(decision.status==="published"&&(product.shop_status!=="active"||product.verification_status!=="verified"||product.owner_status!=="active"||!product.category_active))
        throw identityError(409,"CONFLICT","Product seller, shop or category is not eligible for publication.");
      const result=await tx.query(`UPDATE products SET status=$2,updated_at=NOW() WHERE id=$1 AND status='pending_review' RETURNING id`,[id,decision.status]);
      if(result.rowCount!==1)throw identityError(409,"CONFLICT","Product review changed.");
      const audit=await tx.query<{id:string}>(`INSERT INTO product_moderation_events(product_id,actor_user_id,previous_status,next_status,reason) VALUES($1,$2,'pending_review',$3,$4) RETURNING id`,[id,actor.sub,decision.status,decision.reason]);
      if(audit.rowCount!==1)throw new Error("Product review audit insert failed.");
      return {productId:id,status:decision.status,auditId:audit.rows[0]!.id};
    });
  }
}
