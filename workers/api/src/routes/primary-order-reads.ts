import {Hono} from "hono";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";

const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Order information unavailable."}},{status,headers:safe});
const buyerFn="velnox_marketplace_auth.primary_buyer_orders(text,text,uuid,uuid)";
const buyerOwnedFn="velnox_marketplace_auth.primary_buyer_orders_owned(text,uuid,uuid,uuid)";
const sellerOwnedFn="velnox_marketplace_auth.primary_seller_orders_owned(text,uuid,uuid,uuid)";
const creditsOwnedFn="velnox_marketplace_auth.primary_order_credits_owned(text,uuid,uuid)";
const sellerFn="velnox_marketplace_auth.primary_seller_orders(text,uuid,uuid)";
const creditsFn="velnox_marketplace_auth.primary_order_credits(text,uuid)";
const privateFns=["primary_orders","primary_order_rows","primary_order_view","primary_seller_order_expected_shop"];
// No privileges on application tables or opposite-surface functions. OID lookup
// avoids requiring schema access merely to check the forbidden functions.
async function scoped(db:IDatabaseClient,seller:boolean){
 const required=seller?[sellerOwnedFn,creditsOwnedFn]:[buyerFn,buyerOwnedFn],forbidden=seller?[buyerFn,buyerOwnedFn]:[sellerFn,creditsFn,sellerOwnedFn,creditsOwnedFn];
 const role=seller?"velnox_primary_seller_order_reader":"velnox_primary_buyer_order_reader";
 try{
 const r=(await db.query<{ok:boolean}>(`WITH fns AS (
 SELECT p.oid,p.proname,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='velnox_marketplace_auth'
 )
 SELECT current_user=$1
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) x(f) WHERE NOT EXISTS(SELECT 1 FROM fns p WHERE p.signature=x.f AND has_function_privilege(p.oid,'EXECUTE')))
 AND NOT EXISTS(SELECT 1 FROM unnest($3::text[]) x(f) JOIN fns p ON p.signature=x.f WHERE has_function_privilege(p.oid,'EXECUTE'))
 AND NOT EXISTS(SELECT 1 FROM fns p WHERE p.proname=ANY($4::text[]) AND has_function_privilege(p.oid,'EXECUTE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND c.relkind IN ('r','p','v','m','f')
 AND (has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS ok`,[role,required,forbidden,privateFns])).rows[0];
 return r?.ok===true;
 }catch{return false;}
}
type Scope={Bindings:Bindings;Variables:Variables};
export function createPrimaryOrderReadRoutes(deps:{database?:(e:Bindings,seller:boolean)=>IDatabaseClient}={}){
 const app=new Hono<Scope>();
 const database=deps.database??((e,seller)=>createNeonClient((seller?e.PRIMARY_SELLER_ORDER_DATABASE_URL:e.PRIMARY_BUYER_ORDER_DATABASE_URL)!,e.ENVIRONMENT));
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.get("/:surface/:operation/:id?",async c=>{
  const e=c.env,u=new URL(c.req.url),{surface,operation,id}=c.req.param(),seller=surface==="seller-web";
  if(u.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Order-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(!["web","mobile","seller-web"].includes(surface)||!(operation==="orders"||seller&&operation==="order-credits"&&!id))return fail(404,"NOT_FOUND");
  const params=[...u.searchParams.entries()];
  if(params.length>1||params.length===1&&(id||params[0]![0]!=="cursor"||!U.test(params[0]![1]))||id&&!U.test(id))return fail(400,"VALIDATION_ERROR");
  const cursor=params[0]?.[1]??null;
  const buyerDsn=e.PRIMARY_BUYER_ORDER_DATABASE_URL,sellerDsn=e.PRIMARY_SELLER_ORDER_DATABASE_URL;
  const forbiddenDsns=[e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL];
  const dsn=seller?sellerDsn:buyerDsn;
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||e.PRIMARY_ORDER_READ_ENABLED!=="1"||seller&&e.AUTH_PROVISIONAL_SELLER_WEB!=="1"||
    !dsn||buyerDsn===sellerDsn||forbiddenDsns.includes(dsn))return fail(503,"MARKETPLACE_NOT_READY");
  let token:string|undefined;
  if(surface==="mobile"){
   if(c.req.header("Cookie")||c.req.header("Origin")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else{
   if(c.req.header("Authorization")||c.req.header("Origin")!==(seller?"https://velseller.pages.dev":"https://velshop.pages.dev")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=new RegExp("^"+(seller?"velnox_provisional_seller":"velnox_provisional")+"=([a-f0-9]{64})$").exec(c.req.header("Cookie")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Order-Owner");
  if(surface!=="mobile"&&!U.test(owner??""))return fail(400,"VALIDATION_ERROR");
  if(surface==="mobile"&&owner!==undefined)return fail(400,"VALIDATION_ERROR");
  const db=database(e,seller);
  if(!await scoped(db,seller))return fail(503,"MARKETPLACE_NOT_READY");
  const digest=await hashToken(token);
  const [sql,args]=operation==="order-credits"?["SELECT velnox_marketplace_auth.primary_order_credits_owned($1,$2,$3) data",[digest,owner,cursor]]:
   seller?["SELECT velnox_marketplace_auth.primary_seller_orders_owned($1,$2,$3,$4) data",[digest,owner,cursor,id??null]]:
   surface==="web"?["SELECT velnox_marketplace_auth.primary_buyer_orders_owned($1,$2,$3,$4) data",[digest,owner,cursor,id??null]]:
    ["SELECT velnox_marketplace_auth.primary_buyer_orders($1,$2,$3,$4) data",[digest,surface,cursor,id??null]];
  const data=(await db.query<{data:Record<string,unknown>}>(sql as string,args as unknown[])).rows[0]?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))return fail(503,"MARKETPLACE_NOT_READY");
  if(data.error)return data.error==="UNAUTHORIZED"?fail(401,"UNAUTHORIZED"):data.error==="FORBIDDEN"?fail(403,"FORBIDDEN"):data.error==="NOT_FOUND"?fail(404,"NOT_FOUND"):data.error==="VALIDATION_ERROR"?fail(400,"VALIDATION_ERROR"):fail(503,"MARKETPLACE_NOT_READY");
  if(surface!=="mobile"&&data.owner!==owner)return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json({success:true,data},{headers:safe});
 });
 app.all("*",()=>fail(405,"METHOD_NOT_ALLOWED"));
 return app;
}
export const primaryOrderReadRoutes=createPrimaryOrderReadRoutes();
