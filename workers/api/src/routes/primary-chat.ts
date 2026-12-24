import {Hono} from "hono";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prefix="velnox_marketplace_auth.primary_chat_owned_";
const buyer=["start(text,text,uuid,uuid)","buyer_list(text,text,uuid,uuid)","buyer_read(text,text,uuid,uuid,uuid)","buyer_send(text,text,uuid,uuid,uuid,text)"].map(x=>prefix+x);
const seller=["seller_list(text,uuid,uuid)","seller_read(text,uuid,uuid,uuid)","seller_send(text,uuid,uuid,uuid,text)"].map(x=>prefix+x);
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Chat unavailable."}},{status,headers});
const errors:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,VALIDATION_ERROR:400,CONFLICT:409,RATE_LIMITED:429};
async function scoped(db:IDatabaseClient,isSeller:boolean){
 try{
 const role=isSeller?"velnox_primary_seller_chat_runtime":"velnox_primary_buyer_chat_runtime";
 const required=isSeller?seller:buyer;
 const r=await db.query<{ok:boolean}>(`WITH fns AS (
 SELECT p.oid,p.prosecdef,n.nspname,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature,p.proname
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox')
 )
 SELECT current_user=$1
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication OR rolinherit))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.member WHERE r.rolname=current_user)
 AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) x(f) WHERE NOT EXISTS(SELECT 1 FROM fns p WHERE p.signature=x.f AND p.prosecdef AND has_function_privilege(p.oid,'EXECUTE')))
 AND NOT EXISTS(SELECT 1 FROM fns p WHERE (p.nspname='velnox_marketplace_auth' OR p.prosecdef) AND NOT(p.signature=ANY($2::text[])) AND has_function_privilege(p.oid,'EXECUTE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND c.relkind IN ('r','p','v','m','f','S')
 AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE') ELSE has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_provisional','velnox_sandbox') AND has_schema_privilege(n.oid,'CREATE')) AS ok`,[role,required]);
 return r.rows[0]?.ok===true;
 }catch{return false;}
}
async function readJson(req:Request){
 if(!req.body||!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")??"")||Number(req.headers.get("Content-Length"))>20000)throw Error();
 const reader=req.body.getReader(),d=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});let size=0,raw="";
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>20000){await reader.cancel();throw Error();}raw+=d.decode(x.value,{stream:true});}const v=JSON.parse(raw+d.decode());if(!v||typeof v!=="object"||Array.isArray(v))throw Error();return v as Record<string,unknown>;}finally{reader.releaseLock();}
}
type Scope={Bindings:Bindings;Variables:Variables};
export function createPrimaryChatRoutes(deps:{database?:(e:Bindings,seller:boolean)=>IDatabaseClient}={}){
 const app=new Hono<Scope>();
 const database=deps.database??((e,seller)=>createNeonClient((seller?e.PRIMARY_SELLER_CHAT_DATABASE_URL:e.PRIMARY_BUYER_CHAT_DATABASE_URL)!,e.ENVIRONMENT));
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.all("/:surface/threads/:id?/:op?",async c=>{
  const e=c.env,u=new URL(c.req.url),{surface,id,op}=c.req.param(),isSeller=surface==="seller-web",method=c.req.method;
  if(u.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Chat-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(!["web","mobile","seller-web"].includes(surface))return fail(404,"NOT_FOUND");
  const list=!id&&!op&&method==="GET",start=id==="start"&&!op&&method==="POST"&&!isSeller,read=!!id&&U.test(id)&&op==="messages"&&method==="GET",send=!!id&&U.test(id)&&op==="messages"&&method==="POST";
  if(!list&&!start&&!read&&!send)return fail(405,"METHOD_NOT_ALLOWED");
  const params=[...u.searchParams.entries()];
  if(params.length>1||params.length===1&&(!list&&!read||params[0]![0]!=="cursor"||!U.test(params[0]![1]))||method==="GET"&&c.req.raw.body)return fail(400,"VALIDATION_ERROR");
  const dsns=[e.PRIMARY_BUYER_CHAT_DATABASE_URL,e.PRIMARY_SELLER_CHAT_DATABASE_URL],dsn=dsns[isSeller?1:0];
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||e.PRIMARY_CHAT_ENABLED!=="1"||isSeller&&e.AUTH_PROVISIONAL_SELLER_WEB!=="1"||!dsn||dsns[0]===dsns[1]||
   [e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL,e.PRIMARY_BUYER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_MEDIA_DATABASE_URL,e.PRIMARY_PUBLIC_MEDIA_DATABASE_URL,e.PRIMARY_WISHLIST_DATABASE_URL,e.PRIMARY_SELLER_FULFILLMENT_DATABASE_URL,e.PRIMARY_TEST_PURCHASE_DATABASE_URL,e.PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL].includes(dsn))return fail(503,"MARKETPLACE_NOT_READY");
  let token:string|undefined;
  if(surface==="mobile"){
   if(c.req.header("Cookie")||c.req.header("Origin")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else{
   if(c.req.header("Authorization")||c.req.header("Origin")!==(isSeller?"https://velseller.pages.dev":"https://velshop.pages.dev")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=new RegExp("^"+(isSeller?"velnox_provisional_seller":"velnox_provisional")+"=([a-f0-9]{64})$").exec(c.req.header("Cookie")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const expected=c.req.header("X-Velnox-Chat-Owner");if(!expected||!U.test(expected))return fail(400,"VALIDATION_ERROR");
  let input:Record<string,unknown>={};
  if(start||send){try{input=await readJson(c.req.raw);}catch{return fail(400,"VALIDATION_ERROR");}
   if(start&&(Object.keys(input).length!==1||typeof input.shopId!=="string"||!U.test(input.shopId)))return fail(400,"VALIDATION_ERROR");
   if(send&&(Object.keys(input).length!==2||typeof input.clientId!=="string"||!U.test(input.clientId)||typeof input.body!=="string"||input.body.trim().length<1||input.body.length>4000||new TextEncoder().encode(input.body).byteLength>16000))return fail(400,"VALIDATION_ERROR");
  }
  const db=database(e,isSeller);if(!await scoped(db,isSeller))return fail(503,"MARKETPLACE_NOT_READY");
  const digest=await hashToken(token),cursor=params[0]?.[1]??null,args:unknown[]=[digest,...(isSeller?[]:[surface]),expected];
  let operation:string;
  if(start){operation="start";args.push(input.shopId);}
  else if(list){operation=(isSeller?"seller_":"buyer_")+"list";args.push(cursor);}
  else if(read){operation=(isSeller?"seller_":"buyer_")+"read";args.push(id,cursor);}
  else{operation=(isSeller?"seller_":"buyer_")+"send";args.push(id,input.clientId,input.body);}
  const data=(await db.query<{data:Record<string,unknown>}>(`SELECT ${prefix+operation}(${args.map((_,i)=>"$"+(i+1)).join(",")}) data`,args)).rows[0]?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))return fail(503,"MARKETPLACE_NOT_READY");
  if(data.error){const code=typeof data.error==="string"&&errors[data.error]?data.error:"MARKETPLACE_NOT_READY";return fail(errors[code]??503,code);}
  return Response.json({success:true,data},{status:start||send?201:200,headers});
 });
 app.all("*",()=>fail(404,"NOT_FOUND"));
 return app;
}
export const primaryChatRoutes=createPrimaryChatRoutes();
