import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SITE="https://velshop.pages.dev",INTERNAL="https://velnox-identity.internal";
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Notification request unavailable."}},{status,headers:safe});
const ERR:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,VALIDATION_ERROR:400};
export function createPrimaryBuyerNotificationsRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.all("/:surface/notifications/:action?",bodyLimit({maxSize:1024,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}),async c=>{
  const e=c.env,url=new URL(c.req.url),{surface,action}=c.req.param(),method=c.req.method;
  if(url.origin!==INTERNAL||c.req.header("X-Velnox-Primary-Buyer-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(url.search||!["web","mobile"].includes(surface))return fail(400,"VALIDATION_ERROR");
  const list=!action&&method==="GET",write=method==="POST"&&["read","dismiss","read-all","dismiss-all"].includes(action??"");
  if(!list&&!write)return fail(405,"METHOD_NOT_ALLOWED");
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||e.PRIMARY_BUYER_CART_ADDRESS_ENABLED!=="1"||e.PRIMARY_BUYER_NOTIFICATIONS_ENABLED==="0"||!e.AUTH_PROVISIONAL_DATABASE_URL)return fail(503,"MARKETPLACE_NOT_READY");
  let token:string|undefined;
  if(surface==="web"){
   if(c.req.header("Origin")!==SITE||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }else{
   if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Commerce-Owner");if(!UUID.test(owner??""))return fail(400,"VALIDATION_ERROR");
  let event:string|null=null;
  if(write){
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   const body=await c.req.json().catch(()=>null);
   if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==(["read","dismiss"].includes(action??"")?1:0))return fail(400,"VALIDATION_ERROR");
   if(action==="read"||action==="dismiss"){if(typeof body.id!=="string"||!UUID.test(body.id))return fail(400,"VALIDATION_ERROR");event=body.id;}
  }
  const db=deps.database?.(e)??createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL,e.ENVIRONMENT);
  const digest=await hashToken(token);
  const result=(await db.query<{data:any}>(list?"SELECT velnox_marketplace_auth.buyer_notifications_list($1,$2,$3) AS data":"SELECT velnox_marketplace_auth.buyer_notifications_change($1,$2,$3,$4,$5) AS data",list?[digest,surface,owner]:[digest,surface,owner,action,event])).rows[0]?.data;
  if(result?.error)return fail(ERR[result.error]??503,ERR[result.error]?result.error:"MARKETPLACE_NOT_READY");
  if(!result||result.owner!==owner||result.testOnly!==false||(list?!Array.isArray(result.items)||result.items.length>100||!Number.isSafeInteger(Number(result.unreadCount))||Number(result.unreadCount)<0:result.updated!==true))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json({success:true,data:result},{headers:safe});
 });
 return app;
}
export const primaryBuyerNotificationsRoutes=createPrimaryBuyerNotificationsRoutes();
