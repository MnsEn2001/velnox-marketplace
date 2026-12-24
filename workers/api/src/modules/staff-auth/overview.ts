import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { hashToken } from "../../core/security/password.js";
import type { StaffPrincipal } from "./service.js";

const roles = new Set(["admin","owner","center_admin","center_superadmin"]);
const fields = {
  buyerCount:"buyer_count", sellerCount:"seller_count", verifiedSellerCount:"verified_seller_count",
  pendingSellerCount:"pending_seller_count", shopCount:"shop_count", activeShopCount:"active_shop_count",
  productCount:"product_count", draftProductCount:"draft_product_count", pendingProductCount:"pending_product_count",
  publishedProductCount:"published_product_count", orderCount:"order_count", paidOrderCount:"paid_order_count",
} as const;
type Counter = keyof typeof fields;
export type CenterQaOverview = { scope:"synthetic_prelaunch" } & Record<Counter,number>;
function count(value:unknown):number{
  const n=typeof value==="number"?value:typeof value==="string"&&/^\d+$/.test(value)?Number(value):NaN;
  if(!Number.isSafeInteger(n)||n<0)throw identityUnavailable();
  return n;
}
const forbidden=()=>identityError(403,"FORBIDDEN","Center overview requires an administrator or owner.");
export async function loadCenterQaOverview(db:IDatabaseClient,marker:string|undefined,token:string,principal:StaffPrincipal):Promise<CenterQaOverview>{
  if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!roles.has(principal.role))throw forbidden();
  if(!marker||!/^[0-9a-f]{64}$/.test(marker)||!/^[0-9a-f]{64}$/.test(token))throw identityUnavailable();
  const res=await db.query<Record<string,unknown>>("SELECT * FROM public.center_qa_overview($1,$2)",[marker,await hashToken(token)]);
  if(res.rows.length===0)throw forbidden(); // DB rechecked session/role/marker in the aggregate snapshot.
  if(res.rows.length!==1)throw identityUnavailable();
  const row=res.rows[0]!;
  const counters=Object.fromEntries(Object.entries(fields).map(([output,input])=>[output,count(row[input])])) as Record<Counter,number>;
  if(counters.verifiedSellerCount+counters.pendingSellerCount>counters.sellerCount||
     counters.activeShopCount>counters.shopCount||
     counters.draftProductCount+counters.pendingProductCount+counters.publishedProductCount>counters.productCount||
     counters.paidOrderCount>counters.orderCount)throw identityUnavailable();
  return {scope:"synthetic_prelaunch",...counters};
}

const primaryFields = {
 excludedProductCount:"excluded_product_count", sandboxOrderCount:"sandbox_order_count",
 sandboxPaidOrderCount:"sandbox_paid_order_count", unclassifiedOrderCount:"unclassified_order_count",
 testPurchaseCount:"test_purchase_count", testPaidPurchaseCount:"test_paid_purchase_count",
} as const;
export async function primaryOverviewReady(db:IDatabaseClient):Promise<boolean>{
 try{return (await db.query<{ok:boolean}>(`SELECT current_user='velnox_center_primary_runtime'
   AND has_function_privilege(current_user,'public.center_primary_company_overview(text,text,uuid)','EXECUTE')
   AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='velnox_marketplace_auth' AND c.relname IN ('test_purchase_batches','test_purchase_events')
    AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS ok`)).rows[0]?.ok===true;}
 catch{return false;}
}
export async function loadPrimaryOverview(db:IDatabaseClient,marker:string|undefined,token:string,principal:StaffPrincipal){
 if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!roles.has(principal.role))throw forbidden();
 if(!marker||!/^[0-9a-f]{64}$/.test(marker)||!/^[0-9a-f]{64}$/.test(token)||!await primaryOverviewReady(db))throw identityUnavailable();
 const res=await db.query<Record<string,unknown>>("SELECT * FROM public.center_primary_company_overview($1,$2,$3)",[marker,await hashToken(token),principal.sub]);
 if(!res.rows.length)throw forbidden();
 if(res.rows.length!==1)throw identityUnavailable();
 const row=res.rows[0]!;
 const counters=Object.fromEntries(Object.entries({...fields,...primaryFields}).map(([output,input])=>[output,count(row[input])])) as Record<Counter|keyof typeof primaryFields,number>;
 if(counters.verifiedSellerCount+counters.pendingSellerCount>counters.sellerCount||counters.activeShopCount>counters.shopCount||
 counters.draftProductCount+counters.pendingProductCount+counters.publishedProductCount>counters.productCount||counters.paidOrderCount>counters.orderCount||
 counters.sandboxPaidOrderCount>counters.sandboxOrderCount||counters.testPaidPurchaseCount>counters.testPurchaseCount)throw identityUnavailable();
 return {scope:"primary_marketplace" as const,...counters};
}
