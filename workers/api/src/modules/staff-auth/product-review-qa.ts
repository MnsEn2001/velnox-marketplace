import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { hashToken } from "../../core/security/password.js";
import type { StaffPrincipal } from "./service.js";

const REVIEWER_ROLES=new Set(["admin","owner","center_admin","center_superadmin"]);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN=/^[0-9a-f]{64}$/;
const invalid=()=>identityError(400,"VALIDATION_ERROR","Invalid product review decision.");
const forbidden=()=>identityError(403,"FORBIDDEN","Center product review is not permitted.");
export function validContext(principal:StaffPrincipal,marker:string|undefined,token:string){
  if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!REVIEWER_ROLES.has(principal.role))throw forbidden();
  if(!marker||!TOKEN.test(marker)||!TOKEN.test(token))throw identityUnavailable();
  return marker;
}
function safePrice(n:unknown):number{
  const value=typeof n==="number"?n:typeof n==="string"&&/^\d+$/.test(n)?Number(n):NaN;
  if(!Number.isSafeInteger(value)||value<0)throw identityUnavailable();
  return value;
}
function safeText(x:unknown,max:number){
  if(typeof x!=="string"||x.length===0||x.length>max)throw identityUnavailable();
  return x;
}
export function mapSqlError(e:unknown):never{
  const code=typeof e==="object"&&e&&"code" in e?e.code:undefined;
  if(code==="42501")throw forbidden();
  if(code==="22023")throw invalid();
  if(code==="P0001"||code==="40001"||code==="40P01")throw identityError(409,"CONFLICT","Product review changed or is not eligible.");
  throw identityUnavailable(); // never forward database messages
}
export type ProductReviewDecision={productId:string;status:"published"|"delisted";reason:string|null;reviewedAssets?:string[]};
export function parseCenterQaReviewDecision(body:unknown,media=false):ProductReviewDecision{
  if(!body||typeof body!=="object"||Array.isArray(body))throw invalid();
  const b=body as Record<string,unknown>;
  if(Object.keys(b).some(k=>!["productId","status","reason",...(media?["reviewedAssets"]:[])].includes(k))||
    typeof b.productId!=="string"||!UUID.test(b.productId)||(b.status!=="published"&&b.status!=="delisted")||
    (b.reason!==undefined&&(typeof b.reason!=="string"||b.reason.length>1000)))throw invalid();
  const reason=typeof b.reason==="string"?b.reason.trim()||null:null;
  if(b.status==="delisted"&&!reason)throw invalid();
  let reviewedAssets:string[]|undefined;
  if(b.reviewedAssets!==undefined){
    if(b.status!=="published"||!Array.isArray(b.reviewedAssets)||b.reviewedAssets.length>8||
       !b.reviewedAssets.every(x=>typeof x==="string"&&UUID.test(x))||new Set(b.reviewedAssets).size!==b.reviewedAssets.length)throw invalid();
    reviewedAssets=b.reviewedAssets as string[];
  }
  if(media&&b.status==="published"&&!reviewedAssets)throw invalid();
  return {productId:b.productId,status:b.status,reason,...(reviewedAssets?{reviewedAssets}:{})};
}
const PRIMARY_BLOCKS=new Set(["SELLER_NOT_VERIFIED","SHOP_INACTIVE","OWNER_INACTIVE","CATEGORY_INACTIVE","PRODUCT_NOT_READY"]);
export async function centerQaProductQueue(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,primary=false){
  const resolved=validContext(actor,marker,token);
  let rows:Record<string,unknown>[];
  try{rows=(await db.query<Record<string,unknown>>(primary?"SELECT * FROM public.center_primary_product_review_queue($1,$2)":"SELECT * FROM public.center_qa_product_review_queue($1,$2)",[resolved,await hashToken(token)])).rows;}
  catch(e){return mapSqlError(e);}
  if(rows.length>50)throw identityUnavailable();
  return {scope:primary?"primary_marketplace":"synthetic_prelaunch",products:rows.map(row=>{
    if(typeof row.product_id!=="string"||!UUID.test(row.product_id)||row.status!=="pending_review"||row.currency!=="THB")throw identityUnavailable();
    const blocked=row.blocked_reason;
    if(primary&&(typeof row.publish_eligible!=="boolean"||(row.publish_eligible?blocked!==null:typeof blocked!=="string"||!PRIMARY_BLOCKS.has(blocked))))throw identityUnavailable();
    return {...(primary?{publishEligible:row.publish_eligible,blockedReason:blocked}:{}),id:row.product_id,name:safeText(row.product_name,512),shopName:safeText(row.shop_name,512),price:safePrice(row.price_satang),currency:"THB",status:"pending_review"};
  })};
}
export async function centerQaReviewDecision(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,body:unknown,primary=false,media=false){
  const resolved=validContext(actor,marker,token), d=parseCenterQaReviewDecision(body,primary&&media);
  let rows:Record<string,unknown>[];
  try{rows=(await db.query<Record<string,unknown>>(primary&&media?"SELECT * FROM public.center_primary_product_review_decide_media($1,$2,$3,$4,$5,$6)":primary?"SELECT * FROM public.center_primary_product_review_decide($1,$2,$3,$4,$5)":"SELECT * FROM public.center_qa_product_review_decide($1,$2,$3,$4,$5)",[resolved,await hashToken(token),d.productId,d.status,d.reason,...(primary&&media?[d.reviewedAssets??null]:[])])).rows;}
  catch(e){return mapSqlError(e);}
  if(rows.length===0)throw identityError(404,"NOT_FOUND","Product not found.");
  if(rows.length!==1||rows[0]!.product_id!==d.productId||rows[0]!.status!==d.status||typeof rows[0]!.audit_id!=="string"||!UUID.test(rows[0]!.audit_id as string))throw identityUnavailable();
  return {productId:d.productId,status:d.status,auditId:rows[0]!.audit_id};
}
