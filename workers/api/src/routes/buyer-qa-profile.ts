import {Hono} from "hono";
import type {MiddlewareHandler} from "hono";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {authMiddleware,requireRole} from "../middleware/auth.js";
import {qaPasswordEmail} from "../modules/identity/qa-database.js";
import {validatePrivateMedia,MAX_IMAGE_BYTES} from "../modules/media/private-media-candidate.js";

const ORIGIN="https://velshop.pages.dev";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const err=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Buyer account request could not be completed."}},{status,headers});
const ok=(data:unknown,status=200)=>Response.json({success:true,data},{status,headers});
const imageTypes=new Set(["image/png","image/jpeg","image/webp"]);
type Scope={Bindings:Bindings;Variables:Variables};
export interface ProfileBucket {
 put(key:string,body:ArrayBuffer,options:{httpMetadata:{contentType:string;cacheControl:string};onlyIf:{etagDoesNotMatch:string}}):Promise<unknown|null>;
 get(key:string):Promise<{body:ReadableStream<Uint8Array>;size:number}|null>;
}
async function bounded(request:Request,max:number){
 if(!request.body||Number(request.headers.get("Content-Length"))>max)throw Object.assign(Error(),{status:413});
 const reader=request.body.getReader(); const parts:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Object.assign(Error(),{status:413});}parts.push(value);}}finally{reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length;}return out.buffer;
}
export function createBuyerQaProfileRoutes(deps:{db?:(env:Bindings)=>IDatabaseClient;auth?:MiddlewareHandler<Scope>;bucket?:(env:Bindings)=>ProfileBucket|undefined}={}){
 const routes=new Hono<Scope>();
 const dbFactory=deps.db??(env=>createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT));
 const bucketFactory=deps.bucket??(env=>env.R2_BUCKET as ProfileBucket|undefined);
 const profileGate:MiddlewareHandler<Scope>=async(c,next)=>{
   if(c.env?.ENVIRONMENT!=="qa"||c.env.AUTH_QA_PROFILE_ENABLED!=="1"||!qaPasswordEmail(c.env)||!/^[a-f0-9]{64}$/.test(c.env.AUTH_QA_DB_MARKER??"")||!c.env.DATABASE_URL)return err(503,"UNAVAILABLE");
   if(c.req.header("Origin")!==ORIGIN||c.req.header("Sec-Fetch-Site")==="cross-site")return err(403,"FORBIDDEN");
   await next();
 };
 for(const path of ["/profile","/upload/:kind","/media/:id"])routes.use(path,profileGate,deps.auth??authMiddleware,requireRole("customer"));
 const scope=(c:any)=>{
   const u=c.get("user");const email=qaPasswordEmail(c.env);
   if(!u||!uuid.test(u.sub)||!uuid.test(u.sid??"")||u.role!=="customer"||typeof u.email!=="string"||u.email.toLowerCase()!==email)return null;
   return [c.env.AUTH_QA_DB_MARKER,u.sub,u.sid,email];
 };
 async function query(db:IDatabaseClient,sql:string,params:unknown[]){
   return (await db.query<{data:any}>(sql,params)).rows[0]?.data;
 }
 routes.get("/profile",async c=>{
   const p=scope(c);if(!p)return err(401,"UNAUTHORIZED");
   const data=await query(dbFactory(c.env),"SELECT public.buyer_qa_profile($1,$2,$3,$4) AS data",p);
   return data?ok(data):err(401,"UNAUTHORIZED");
 });
 routes.put("/profile",async c=>{
   const p=scope(c);if(!p)return err(401,"UNAUTHORIZED");
   if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return err(415,"VALIDATION_ERROR");
   let body:any;try{body=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(await bounded(c.req.raw,4096)));}catch{return err(400,"VALIDATION_ERROR");}
   if(!body||typeof body!=="object"||Array.isArray(body)||!Object.keys(body).length||Object.keys(body).some(k=>k!=="name"&&k!=="phone"))return err(400,"VALIDATION_ERROR");
   if("name" in body&&(typeof body.name!=="string"||body.name.trim().length<2||body.name.trim().length>80))return err(400,"VALIDATION_ERROR");
   if("phone" in body&&typeof body.phone!=="string")return err(400,"VALIDATION_ERROR");
   const phone=typeof body.phone==="string"?body.phone.trim():null;
   if(phone&&!/^[0-9+() -]{6,20}$/.test(phone))return err(400,"VALIDATION_ERROR");
   const data=await query(dbFactory(c.env),"SELECT public.buyer_qa_update_profile($1,$2,$3,$4,$5,$6,$7) AS data",[...p,body.name?.trim()??null,phone||null,"phone" in body]);
   return data?ok(data):err(401,"UNAUTHORIZED");
 });
 routes.post("/upload/:kind",async c=>{
   const p=scope(c);if(!p)return err(401,"UNAUTHORIZED");
   const kind=c.req.param("kind");if(kind!=="avatar"&&kind!=="cover")return err(404,"NOT_FOUND");
   const purpose=kind==="avatar"?"avatar":"profile_cover",type=c.req.header("Content-Type")??"";
   if(!imageTypes.has(type))return err(415,"VALIDATION_ERROR");
   const bucket=bucketFactory(c.env);if(!bucket)return err(503,"UNAVAILABLE");
   let bytes:ArrayBuffer;let format;
   try{bytes=await bounded(c.req.raw,MAX_IMAGE_BYTES);format=validatePrivateMedia(purpose,type,bytes);}catch(e){return (e as {status?:number})?.status===413?err(413,"PAYLOAD_TOO_LARGE"):err(400,"VALIDATION_ERROR");}
   const db=dbFactory(c.env),id=crypto.randomUUID();
   const reserve=await query(db,"SELECT public.buyer_qa_media_reserve($1,$2,$3,$4,$5,$6,$7,$8) AS data",[...p,id,purpose,format.contentType,bytes.byteLength]);
   if(reserve?.quota)return err(429,"QUOTA_EXCEEDED");
   const key=`private/v1/${p[1]}/${id}.${format.extension}`;
   if(reserve?.id!==id||reserve.key!==key)return err(401,"UNAUTHORIZED");
   try{
     const put=await bucket.put(key,bytes,{httpMetadata:{contentType:format.contentType,cacheControl:"private, no-store"},onlyIf:{etagDoesNotMatch:"*"}});
     if(!put)throw Error("object not accepted");
     const data=await query(db,"SELECT public.buyer_qa_media_finish($1,$2,$3,$4,$5,true) AS data",[...p,id]);
     if(!data)return err(503,"UNAVAILABLE");
     return ok(data,201);
   }catch{
     // Do not remove objects after an ambiguous DB result; keep pending/failed private and quota-charged.
     try{await query(db,"SELECT public.buyer_qa_media_finish($1,$2,$3,$4,$5,false) AS data",[...p,id]);}catch{}
     return err(503,"UNAVAILABLE");
   }
 });
 routes.get("/media/:id",async c=>{
   const p=scope(c);if(!p)return err(401,"UNAUTHORIZED");
   const id=c.req.param("id");if(!uuid.test(id))return err(404,"NOT_FOUND");
   const bucket=bucketFactory(c.env);if(!bucket)return err(503,"UNAVAILABLE");
   const asset=await query(dbFactory(c.env),"SELECT public.buyer_qa_media_read($1,$2,$3,$4,$5) AS data",[...p,id]);
   if(!asset||!imageTypes.has(asset.contentType)||!Number.isInteger(asset.size)||asset.size<1||asset.size>MAX_IMAGE_BYTES)return err(404,"NOT_FOUND");
   const ext=asset.contentType==="image/webp"?"webp":asset.contentType==="image/png"?"png":"jpg";
   if(asset.key!==`private/v1/${p[1]}/${id}.${ext}`)return err(404,"NOT_FOUND");
   const obj=await bucket.get(asset.key);if(!obj||obj.size!==asset.size)return err(503,"UNAVAILABLE");
   return new Response(obj.body,{headers:{...headers,"Content-Type":asset.contentType,"Content-Length":String(asset.size),"Cross-Origin-Resource-Policy":"same-origin"}});
 });
 return routes;
}
export const buyerQaProfileRoutes=createBuyerQaProfileRoutes();
