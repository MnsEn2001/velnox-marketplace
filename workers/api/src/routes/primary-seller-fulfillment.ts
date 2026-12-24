import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id=(x:unknown):x is string=>typeof x==="string"&&U.test(x);
const integer=(x:unknown,max:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=1&&x<=max;
const text=(x:unknown):x is string=>typeof x==="string"&&x===x.trim()&&x.length>=1&&x.length<=100&&!/[\u0000-\u001f\u007f]/.test(x);
const prefix="velnox_marketplace_auth.seller_fulfillment_";
const required=["origin(text,uuid)","origin_set(text,uuid,text,text,text,text)","parcel(text,uuid,uuid)","parcel_set(text,uuid,uuid,uuid,integer,integer,integer,integer)"].map(x=>prefix+x);
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Shipping profile unavailable."}},{status,headers:safe});
const ok=(data:unknown)=>Response.json({success:true,data},{headers:safe});
const errors:Record<string,number>={FORBIDDEN:403,UNAUTHORIZED:401,NOT_FOUND:404,VALIDATION_ERROR:400};
async function scoped(db:IDatabaseClient,readOnly:boolean){
 const role=readOnly?"velnox_primary_seller_fulfillment_reader":"velnox_primary_seller_fulfillment_runtime";
 const allowed=readOnly?[required[0],required[2]]:required;
 try{
  const r=await db.query<{ok:boolean}>(`WITH fns AS (
    SELECT p.oid,p.proname,p.prosecdef,n.nspname,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox'))
    SELECT current_user=$2
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolinherit))
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON m.member=r.oid WHERE r.rolname=current_user)
    AND NOT EXISTS(SELECT 1 FROM unnest($1::text[]) x(f) WHERE NOT EXISTS(SELECT 1 FROM fns p WHERE p.signature=x.f AND p.prosecdef AND has_function_privilege(p.oid,'EXECUTE')))
    AND NOT EXISTS(SELECT 1 FROM fns p WHERE NOT(p.signature=ANY($1::text[])) AND (p.nspname='velnox_marketplace_auth' OR p.prosecdef) AND has_function_privilege(p.oid,'EXECUTE'))
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND c.relkind IN ('r','p','v','m','f','S')
      AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE')
      ELSE has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND has_schema_privilege(n.oid,'CREATE')) AS ok`,[allowed,role]);return r.rows[0]?.ok===true;
 }catch{return false}
}
export function createPrimarySellerFulfillmentRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.use("*",bodyLimit({maxSize:4096,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}));
 const handler=async(c:any)=>{
  const e=c.env as Bindings,url=new URL(c.req.url),method=c.req.method;
  const shop=c.req.param("shop"),product=c.req.param("product"),read=method==="GET";
  if(url.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Seller-Fulfillment-Gateway")!=="1"||c.req.header("Origin")!=="https://velseller.pages.dev"||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  if(url.search||!id(shop)||product!==undefined&&!id(product)||read&&c.req.raw.body)return fail(400,"VALIDATION_ERROR");
  if(!read&&method!=="PUT")return fail(405,"METHOD_NOT_ALLOWED");
  const readOnly=e.PRIMARY_SELLER_FULFILLMENT_ENABLED!=="1";
  const dsn=readOnly?e.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_DATABASE_URL:e.PRIMARY_SELLER_FULFILLMENT_DATABASE_URL;
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||(readOnly&&(!read||e.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_ENABLED!=="1"))||!dsn||[e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_SELLER_MEDIA_DATABASE_URL,e.PRIMARY_SELLER_CHAT_DATABASE_URL,e.PRIMARY_SELLER_ORDER_DATABASE_URL,e.PRIMARY_WISHLIST_DATABASE_URL,e.PRIMARY_WISHLIST_READ_ONLY_DATABASE_URL,readOnly?e.PRIMARY_SELLER_FULFILLMENT_DATABASE_URL:e.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_DATABASE_URL].includes(dsn))return fail(503,"MARKETPLACE_NOT_READY");
  const token=/^velnox_provisional_seller=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];if(!token)return fail(401,"UNAUTHORIZED");
  let op=product?"parcel":"origin",args:unknown[]=[await hashToken(token),shop];if(product)args.push(product);
  if(!read){
   if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   let body:any;try{body=await c.req.json()}catch{return fail(400,"VALIDATION_ERROR")}
   if(!body||typeof body!=="object"||Array.isArray(body))return fail(400,"VALIDATION_ERROR");
   if(product){if(Object.keys(body).length!==5||!(body.variantId===null||id(body.variantId))||!integer(body.weightGrams,300000)||!integer(body.lengthMm,5000)||!integer(body.widthMm,5000)||!integer(body.heightMm,5000))return fail(400,"VALIDATION_ERROR");
    args.push(body.variantId,body.weightGrams,body.lengthMm,body.widthMm,body.heightMm);
   }else{if(Object.keys(body).length!==4||typeof body.postcode!=="string"||! /^[1-9][0-9]{4}$/.test(body.postcode)||!text(body.province)||!text(body.district)||!text(body.subdistrict))return fail(400,"VALIDATION_ERROR");args.push(body.postcode,body.province,body.district,body.subdistrict);}
   op+="_set";
  }
  const db=deps.database?.(e)??createNeonClient(dsn,e.ENVIRONMENT);if(!await scoped(db,readOnly))return fail(503,"MARKETPLACE_NOT_READY");
  const result=(await db.query<{data:any}>(`SELECT ${prefix+op}(${args.map((_,i)=>"$"+(i+1)).join(",")}) data`,args)).rows[0]?.data;
  if(!result||typeof result!=="object"||Array.isArray(result))return fail(503,"MARKETPLACE_NOT_READY");
  if(result.error)return fail(errors[result.error]??503,errors[result.error]?result.error:"MARKETPLACE_NOT_READY");
  return ok({...result,writable:!readOnly});
 };
 app.all("/shops/:shop/origin",handler);
 app.all("/shops/:shop/products/:product/parcel",handler);
 app.all("*",()=>fail(404,"NOT_FOUND"));return app;
}
export const primarySellerFulfillmentRoutes=createPrimarySellerFulfillmentRoutes();
