import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Seller notifications unavailable."}},{status,headers:safe});
const ERR:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,VALIDATION_ERROR:400};
export function createPrimarySellerNotificationRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.all("/notifications/:action?",bodyLimit({maxSize:1024,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}),async c=>{
  const e=c.env,u=new URL(c.req.url),action=c.req.param("action"),method=c.req.method;
  if(u.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Seller-Notification-Gateway")!=="1"||c.req.header("Origin")!=="https://velseller.pages.dev"||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  if(u.search)return fail(400,"VALIDATION_ERROR");
  const list=method==="GET"&&!action,write=method==="POST"&&["read","dismiss","read-all","dismiss-all"].includes(action??"");
  if(!list&&!write)return fail(405,"METHOD_NOT_ALLOWED");
  // Existing production seller/order readiness and the new RPC grants are
  // required; no additional Workers binding or paid plan is needed.
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||e.AUTH_PROVISIONAL_SELLER_WEB!=="1"||e.PRIMARY_ORDER_READ_ENABLED!=="1"||!e.AUTH_PROVISIONAL_DATABASE_URL)return fail(503,"MARKETPLACE_NOT_READY");
  const token=/^velnox_provisional_seller=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  if(!token)return fail(401,"UNAUTHORIZED");
  const shop=c.req.header("X-Velnox-Seller-Notification-Shop");if(!U.test(shop??""))return fail(400,"VALIDATION_ERROR");
  let event:string|null=null;
  if(write){
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   const body=await c.req.json().catch(()=>null),one=action==="read"||action==="dismiss";
   if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==(one?1:0))return fail(400,"VALIDATION_ERROR");
   if(one){if(typeof body.id!=="string"||!U.test(body.id))return fail(400,"VALIDATION_ERROR");event=body.id;}
  }
  const db=deps.database?.(e)??createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL,e.ENVIRONMENT);
  const digest=await hashToken(token),data=(await db.query<{data:any}>(list?"SELECT velnox_marketplace_auth.seller_notifications_list($1,$2) AS data":"SELECT velnox_marketplace_auth.seller_notifications_change($1,$2,$3,$4) AS data",list?[digest,shop]:[digest,shop,action,event])).rows[0]?.data;
  if(data?.error)return fail(ERR[data.error]??503,ERR[data.error]?data.error:"MARKETPLACE_NOT_READY");
  if(!data||data.owner!==shop||data.testOnly!==false||(list?!Array.isArray(data.items)||data.items.length>100||!Number.isSafeInteger(Number(data.unreadCount))||Number(data.unreadCount)<0:data.updated!==true))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json({success:true,data},{headers:safe});
 });
 return app;
}
export const primarySellerNotificationRoutes=createPrimarySellerNotificationRoutes();
