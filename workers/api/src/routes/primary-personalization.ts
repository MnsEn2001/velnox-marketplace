import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
import {safePersonalization,safePersonalizationAction} from "../../../../packages/shared/cloudflare/personalization.mjs";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Personalization unavailable."}},{status,headers});
const codes:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,VALIDATION_ERROR:400,NOT_FOUND:404,REQUEST_CHANGED:409,RATE_LIMITED:429};
export function createPrimaryPersonalizationRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.all("/:surface/preferences",bodyLimit({maxSize:512,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}),async c=>{
  const e=c.env,u=new URL(c.req.url),surface=c.req.param("surface"),method=c.req.method;
  if(u.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Personalization-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(!["web","mobile"].includes(surface)||u.search)return fail(404,"NOT_FOUND");
  if(!["GET","POST"].includes(method))return fail(405,"METHOD_NOT_ALLOWED");
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||!e.AUTH_PROVISIONAL_DATABASE_URL)return fail(503,"MARKETPLACE_NOT_READY");
  let token:string|undefined;
  if(surface==="mobile"){
   if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else{
   if(c.req.header("Origin")!=="https://velshop.pages.dev"||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Personalization-Owner");
  if(!U.test(owner??""))return fail(400,"VALIDATION_ERROR");
  let action="read",product:string|null=null;
  if(method==="POST"){
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   const b=safePersonalizationAction(await c.req.json().catch(()=>null));if(!b)return fail(400,"VALIDATION_ERROR");
   action=b.action;if(b.action==="view")product=b.productId;
  }
  const db=deps.database?.(e)??createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL,e.ENVIRONMENT);
  const r=(await db.query<{value:any}>("SELECT velnox_marketplace_auth.personalization($1,$2,$3,$4,$5) value",[await hashToken(token),surface,owner,action,product])).rows[0]?.value;
  if(r?.error)return fail(codes[r.error]??503,codes[r.error]?r.error:"MARKETPLACE_NOT_READY");
  const data=safePersonalization(r,owner);return data?Response.json({success:true,data},{headers}):fail(503,"MARKETPLACE_NOT_READY");
 });
 return app;
}
export const primaryPersonalizationRoutes=createPrimaryPersonalizationRoutes();
