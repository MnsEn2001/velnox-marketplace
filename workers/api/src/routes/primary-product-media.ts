import {Hono} from "hono";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import {MAX_IMAGE_BYTES} from "../modules/media/private-media-candidate.js";
import {validateProductImage,boundedProductImage} from "../modules/media/product-image.js";

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const types=new Map([["image/jpeg","jpg"],["image/png","png"],["image/webp","webp"]]);
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Product image unavailable."}},{status,headers:safe});
const ok=(data:unknown,status=200)=>Response.json({success:true,data},{status,headers:safe});
const errors:Record<string,number>={VALIDATION_ERROR:400,NOT_FOUND:404,PRODUCT_NOT_EDITABLE:409,MEDIA_LIMIT:409,MEDIA_QUOTA:429,MEDIA_CONFLICT:409};
const sellerFns=["seller_product_media_owned_list(text,uuid,uuid)","seller_product_media_owned_reserve(text,uuid,uuid,uuid,text,integer)","seller_product_media_owned_finish(text,uuid,uuid,uuid,boolean)",
 "seller_product_media_owned_read(text,uuid,uuid,uuid)","seller_product_media_owned_remove(text,uuid,uuid,uuid)","seller_product_media_owned_primary(text,uuid,uuid,uuid)"].map(x=>"velnox_marketplace_auth."+x);
const publicFn="public.primary_product_media_read(uuid)";
export interface ProductMediaBucket{
 put(key:string,body:ArrayBuffer,options:{httpMetadata:{contentType:string;cacheControl:string};onlyIf:{etagDoesNotMatch:string}}):Promise<unknown|null>;
 get(key:string):Promise<{body:ReadableStream<Uint8Array>;size:number}|null>;
}
async function scoped(db:IDatabaseClient,seller:boolean){
 const required=seller?sellerFns:[publicFn];
 const role=seller?"velnox_primary_seller_media_runtime":"velnox_primary_public_media_reader";
 try{
 const r=(await db.query<{ok:boolean}>(`WITH fns AS (
 SELECT p.oid,p.prosecdef,n.nspname,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature,p.proname
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='public' OR left(n.nspname,7)='velnox_')
 )
 SELECT current_user=$1
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolinherit))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.member WHERE r.rolname=current_user)
 AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) x(f) WHERE NOT EXISTS(SELECT 1 FROM fns p WHERE p.signature=x.f AND p.prosecdef AND has_function_privilege(p.oid,'EXECUTE')))
 AND NOT EXISTS(SELECT 1 FROM fns p WHERE (p.nspname='velnox_marketplace_auth' OR p.prosecdef) AND NOT(p.signature=ANY($2::text[])) AND has_function_privilege(p.oid,'EXECUTE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname='public' OR left(n.nspname,7)='velnox_') AND c.relkind IN ('r','p','v','m','f','S')
 AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE') ELSE has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE (n.nspname='public' OR left(n.nspname,7)='velnox_') AND has_schema_privilege(n.oid,'CREATE')) AS ok`,[role,required])).rows[0];
 return r?.ok===true;
 }catch{return false;}
}
const assetKey=(key:unknown,id:string,type:string)=>typeof key==="string"&&new RegExp("^private/v1/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/"+id+"\\."+types.get(type)+"$").test(key);
function list(data:unknown){
 if(!data||typeof data!=="object"||Array.isArray(data))return null;
 const p=data as {items?:unknown};
 if(!Array.isArray(p.items)||p.items.length>8)return null;
 const ids=new Set<string>();let primaries=0;
 const items=[];
 for(const row of p.items){
  if(!row||typeof row.id!=="string"||!UUID.test(row.id)||ids.has(row.id)||!types.has(row.contentType)||!Number.isSafeInteger(row.sizeBytes)||row.sizeBytes<1||row.sizeBytes>MAX_IMAGE_BYTES||typeof row.isPrimary!=="boolean")return null;
  ids.add(row.id);if(row.isPrimary)primaries++;
  items.push({id:row.id,contentType:row.contentType,sizeBytes:row.sizeBytes,isPrimary:row.isPrimary});
 }
 return (items.length===0?primaries===0:primaries===1)?{items}:null;
}
const asError=(data:Record<string,unknown>|null,defaultStatus=401)=>!data?fail(defaultStatus,defaultStatus===404?"NOT_FOUND":"UNAUTHORIZED"):
 typeof data.error==="string"&&errors[data.error]?fail(errors[data.error]!,data.error):fail(503,"MARKETPLACE_NOT_READY");
type Scope={Bindings:Bindings;Variables:Variables};
export function createPrimaryProductMediaRoutes(deps:{database?:(env:Bindings,seller:boolean)=>IDatabaseClient;bucket?:(env:Bindings)=>ProductMediaBucket|undefined}={}){
 const app=new Hono<Scope>();
 const database=deps.database??((e,seller)=>createNeonClient((seller?e.PRIMARY_SELLER_MEDIA_DATABASE_URL:e.PRIMARY_PUBLIC_MEDIA_DATABASE_URL)!,e.ENVIRONMENT));
 const bucketFor=deps.bucket??(e=>e.PRIMARY_PRODUCT_MEDIA_BUCKET as ProductMediaBucket|undefined);
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 const configured=(e:Bindings,seller:boolean)=>{
  const sellerDsn=e.PRIMARY_SELLER_MEDIA_DATABASE_URL,publicDsn=e.PRIMARY_PUBLIC_MEDIA_DATABASE_URL,dsn=seller?sellerDsn:publicDsn;
  return !!dsn&&sellerDsn!==publicDsn&&![e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL,e.PRIMARY_BUYER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_ORDER_DATABASE_URL].includes(dsn)&&
   (seller?e.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&e.AUTH_PROVISIONAL_SELLER_WEB==="1"&&e.PRIMARY_SELLER_PRODUCTS_ENABLED==="1"&&e.PRIMARY_PRODUCT_MEDIA_ENABLED==="1":e.PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED==="1");
 };
 const internal=(c:any)=>{const u=new URL(c.req.url);return u.origin==="https://velnox-identity.internal"&&!u.search&&c.req.header("X-Velnox-Primary-Product-Media-Gateway")==="1";};
 async function rpc(db:IDatabaseClient,fn:string,args:unknown[]):Promise<Record<string,unknown>|null>{
  const r=(await db.query<{data:Record<string,unknown>|null}>(`SELECT ${fn}(${args.map((_,i)=>"$"+(i+1)).join(",")}) data`,args)).rows[0]?.data;
  return r&&typeof r==="object"&&!Array.isArray(r)?r:null;
 }
 async function imageResponse(asset:Record<string,unknown>,id:string,bucket:ProductMediaBucket){
  const type=asset.contentType,size=asset.size,key=asset.key;
  if(typeof type!=="string"||!types.has(type)||typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>MAX_IMAGE_BYTES||!assetKey(key,id,type))return fail(404,"NOT_FOUND");
  const obj=await bucket.get(key as string);
  if(!obj||obj.size!==size||!obj.body)return fail(503,"MARKETPLACE_NOT_READY");
  return new Response(obj.body,{headers:{...safe,"Content-Type":type,"Content-Length":String(size),"Cross-Origin-Resource-Policy":"same-origin"}});
 }
 app.get("/public/:asset",async c=>{
  const e=c.env,id=c.req.param("asset");
  if(!internal(c)||c.req.header("Authorization")||c.req.header("Cookie")||c.req.header("Origin"))return fail(403,"FORBIDDEN");
  if(!UUID.test(id))return fail(404,"NOT_FOUND");
  const bucket=bucketFor(e);if(!configured(e,false)||!bucket)return fail(503,"MARKETPLACE_NOT_READY");
  const db=database(e,false);if(!await scoped(db,false))return fail(503,"MARKETPLACE_NOT_READY");
  const info=await rpc(db,"public.primary_product_media_read",[id]);
  return info&&!info.error?imageResponse(info,id,bucket):fail(404,"NOT_FOUND");
 });
 app.all("/seller/:product/:asset?/:operation?",async c=>{
  const e=c.env,{product,asset,operation}=c.req.param(),method=c.req.method;
  if(!internal(c)||c.req.header("Origin")!=="https://velseller.pages.dev"||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  if(!UUID.test(product)||asset&&!UUID.test(asset)||operation&&operation!=="primary")return fail(404,"NOT_FOUND");
  const upload=!asset&&!operation&&method==="POST",read=method==="GET"&&!operation,remove=method==="DELETE"&&!!asset&&!operation,primary=method==="POST"&&!!asset&&operation==="primary";
  if(!upload&&!read&&!remove&&!primary)return fail(405,"METHOD_NOT_ALLOWED");
  if(!upload&&c.req.raw.body)return fail(400,"VALIDATION_ERROR");
  const token=/^velnox_provisional_seller=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];if(!token)return fail(401,"UNAUTHORIZED");
  const shop=c.req.header("X-Velnox-Media-Shop");if(!shop||!UUID.test(shop))return fail(400,"VALIDATION_ERROR");
  const bucket=bucketFor(e);if(!configured(e,true)||!bucket)return fail(503,"MARKETPLACE_NOT_READY");
  const db=database(e,true);if(!await scoped(db,true))return fail(503,"MARKETPLACE_NOT_READY");
  const digest=await hashToken(token),prefix="velnox_marketplace_auth.seller_product_media_owned_";
  if(read&&asset){const info=await rpc(db,prefix+"read",[digest,shop,product,asset]);return info&&!info.error?imageResponse(info,asset,bucket):asError(info,404);}
  if(!upload){
   const data=await rpc(db,prefix+(remove?"remove":primary?"primary":"list"),asset?[digest,shop,product,asset]:[digest,shop,product]);
   const items=list(data);return items?ok(items):asError(data);
  }
  const type=c.req.header("Content-Type")??"";if(!types.has(type))return fail(415,"VALIDATION_ERROR");
  let bytes:ArrayBuffer,format;try{bytes=await boundedProductImage(c.req.raw);format=validateProductImage(type,bytes);}catch(err){return (err as {status?:number})?.status===413?fail(413,"PAYLOAD_TOO_LARGE"):fail(400,"VALIDATION_ERROR");}
  const id=crypto.randomUUID();
  const reserved=await rpc(db,prefix+"reserve",[digest,shop,product,id,format.contentType,bytes.byteLength]);
  if(!reserved||reserved.error||reserved.id!==id||!assetKey(reserved.key,id,format.contentType))return asError(reserved);
  try{
   const put=await bucket.put(reserved.key as string,bytes,{httpMetadata:{contentType:format.contentType,cacheControl:"private, no-store"},onlyIf:{etagDoesNotMatch:"*"}});
   if(!put)throw Error("R2 write rejected");
   const result=await rpc(db,prefix+"finish",[digest,shop,product,id,true]),items=list(result);
   if(!items||!items.items.some(x=>x.id===id))return asError(result);
   return ok(items,201);
  }catch{
   // Ambiguous storage or DB writes remain private and quota-charged. Never delete a
   // potentially committed attachment or replace another object automatically.
   try{await rpc(db,prefix+"finish",[digest,shop,product,id,false]);}catch{}
   return fail(503,"MARKETPLACE_NOT_READY");
  }
 });
 return app;
}
export const primaryProductMediaRoutes=createPrimaryProductMediaRoutes();
