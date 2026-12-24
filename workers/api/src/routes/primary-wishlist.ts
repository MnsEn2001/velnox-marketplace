import {Hono} from "hono";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prefix="velnox_marketplace_auth.primary_wishlist_";
const required=["list(text,text,uuid,uuid)","status(text,text,uuid,uuid)","set(text,text,uuid,uuid,boolean)"].map(x=>prefix+x);
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const reject=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Wishlist unavailable."}},{status,headers:safe});
const errorStatus:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,VALIDATION_ERROR:400,NOT_FOUND:404,WISHLIST_LIMIT:409,RATE_LIMITED:429};
async function scoped(db:IDatabaseClient,readOnly:boolean){
 const role=readOnly?"velnox_primary_buyer_wishlist_reader":"velnox_primary_buyer_wishlist_runtime";
 const allowed=readOnly?required.slice(0,2):required;
 try{
  const r=await db.query<{ok:boolean}>(`WITH fns AS (
  SELECT p.oid,p.proname,p.prosecdef,n.nspname,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox')
  ) SELECT current_user=$2
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolinherit))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.member WHERE r.rolname=current_user)
 AND NOT EXISTS(SELECT 1 FROM unnest($1::text[]) x(f) WHERE NOT EXISTS(SELECT 1 FROM fns p WHERE p.signature=x.f AND p.prosecdef AND has_function_privilege(p.oid,'EXECUTE')))
 AND NOT EXISTS(SELECT 1 FROM fns p WHERE (p.nspname='velnox_marketplace_auth' OR p.prosecdef) AND NOT(p.signature=ANY($1::text[])) AND has_function_privilege(p.oid,'EXECUTE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND c.relkind IN ('r','p','v','m','f','S')
 AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE') ELSE has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND has_schema_privilege(n.oid,'CREATE')) AS ok`,[allowed,role]);
 return r.rows[0]?.ok===true;
 }catch{return false;}
}
async function payload(request:Request):Promise<Record<string,unknown>>{
 if(!request.body||!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")??"")||Number(request.headers.get("Content-Length"))>2048)throw Error();
 const reader=request.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});let raw="",len=0;
 try{for(;;){let chunk=await reader.read();if(chunk.done)break;len+=chunk.value.length;if(len>2048){await reader.cancel();throw Error()}raw+=decoder.decode(chunk.value,{stream:true})}
 const o=JSON.parse(raw+decoder.decode());if(!o||typeof o!=="object"||Array.isArray(o))throw Error();return o;}finally{reader.releaseLock()}
}
export function createPrimaryWishlistRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const routes=new Hono<{Bindings:Bindings;Variables:Variables}>();
 routes.onError(()=>reject(503,"MARKETPLACE_NOT_READY"));
 routes.all("/:surface/items/:id?",async c=>{
  const e=c.env,url=new URL(c.req.url),{surface,id}=c.req.param(),m=c.req.method;
  if(url.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Wishlist-Gateway")!=="1")return reject(403,"FORBIDDEN");
  if(surface!=="web"&&surface!=="mobile")return reject(404,"NOT_FOUND");
  const list=m==="GET"&&!id,read=m==="GET"&&!!id&&U.test(id),write=m==="POST"&&id==="state";
  if(!list&&!read&&!write)return reject(405,"METHOD_NOT_ALLOWED");
  const params=[...url.searchParams.entries()];
  if(params.length>1||params.length===1&&(!list||params[0]![0]!=="cursor"||!U.test(params[0]![1]))||m==="GET"&&c.req.raw.body)return reject(400,"VALIDATION_ERROR");
  const readOnly=e.PRIMARY_WISHLIST_ENABLED!=="1";
  const dsn=readOnly?e.PRIMARY_WISHLIST_READ_ONLY_DATABASE_URL:e.PRIMARY_WISHLIST_DATABASE_URL;
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||(readOnly&&(write||e.PRIMARY_WISHLIST_READ_ONLY_ENABLED!=="1"))||!dsn||
    [e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_BUYER_CHAT_DATABASE_URL,e.PRIMARY_SELLER_CHAT_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL,e.PRIMARY_BUYER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_MEDIA_DATABASE_URL,e.PRIMARY_PUBLIC_MEDIA_DATABASE_URL,e.PRIMARY_SELLER_FULFILLMENT_DATABASE_URL,e.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_DATABASE_URL,readOnly?e.PRIMARY_WISHLIST_DATABASE_URL:e.PRIMARY_WISHLIST_READ_ONLY_DATABASE_URL].includes(dsn))return reject(503,"MARKETPLACE_NOT_READY");
  let token:string|undefined;
  if(surface==="mobile"){
   if(c.req.header("Cookie")||c.req.header("Origin")||c.req.header("Sec-Fetch-Site"))return reject(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else{
   if(c.req.header("Authorization")||c.req.header("Origin")!=="https://velshop.pages.dev"||c.req.header("Sec-Fetch-Site")==="cross-site")return reject(403,"FORBIDDEN");
   token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }
  if(!token)return reject(401,"UNAUTHORIZED");
  const expected=c.req.header("X-Velnox-Wishlist-Owner");
  if(!expected||!U.test(expected))return reject(400,"VALIDATION_ERROR");
  let input:Record<string,unknown>={};
  if(write){
   try{input=await payload(c.req.raw)}catch{return reject(400,"VALIDATION_ERROR")}
   if(Object.keys(input).length!==2||typeof input.productId!=="string"||!U.test(input.productId)||typeof input.saved!=="boolean")return reject(400,"VALIDATION_ERROR");
  }
  const db=deps.database?.(e)??createNeonClient(dsn,e.ENVIRONMENT);
  if(!await scoped(db,readOnly))return reject(503,"MARKETPLACE_NOT_READY");
  const digest=await hashToken(token),args:unknown[]=[digest,surface,expected];let op:string;
  if(list){op="list";args.push(params[0]?.[1]??null)}else if(read){op="status";args.push(id)}else{op="set";args.push(input.productId,input.saved)}
  const data=(await db.query<{data:Record<string,unknown>}>(`SELECT ${prefix+op}(${args.map((_,i)=>"$"+(i+1)).join(",")}) data`,args)).rows[0]?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))return reject(503,"MARKETPLACE_NOT_READY");
  if(data.error){const code=typeof data.error==="string"&&errorStatus[data.error]?data.error:"MARKETPLACE_NOT_READY";return reject(errorStatus[code]??503,code)}
  return Response.json({success:true,data:{...data,writable:!readOnly}},{status:200,headers:safe});
 });
 routes.all("*",()=>reject(404,"NOT_FOUND"));
 return routes;
}
export const primaryWishlistRoutes=createPrimaryWishlistRoutes();
