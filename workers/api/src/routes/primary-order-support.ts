import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {z} from "@velnox/validation";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";
const U=/^[a-f0-9]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const uuid=z.string().regex(U);
const change=z.discriminatedUnion("action",[
 z.object({action:z.literal("request"),kind:z.enum(["cancel","return"]),reason:z.enum(["ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other"])}).strict(),
 z.object({action:z.literal("acknowledge"),requestId:uuid}).strict(),
 z.object({action:z.literal("withdraw"),requestId:uuid}).strict()
]);
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Order support request unavailable."}},{status,headers:safe});
const ERR:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,NOT_FOUND:404,VALIDATION_ERROR:400,ORDER_NOT_ELIGIBLE:409,REQUEST_EXISTS:409,REQUEST_CHANGED:409};
export function createPrimaryOrderSupportRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(()=>fail(503,"MARKETPLACE_NOT_READY"));
 app.all("/:surface/order-support/:id",bodyLimit({maxSize:512,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}),async c=>{
  const e=c.env,u=new URL(c.req.url),{surface,id}=c.req.param(),method=c.req.method;
  if(u.origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Support-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(!["web","mobile","seller-web"].includes(surface)||!U.test(id)||u.search)return fail(400,"VALIDATION_ERROR");
  if(method!=="GET"&&method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
  if(e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||e.PRIMARY_ORDER_READ_ENABLED!=="1"||!e.AUTH_PROVISIONAL_DATABASE_URL)return fail(503,"MARKETPLACE_NOT_READY");
  const seller=surface==="seller-web";let token:string|undefined;
  if(surface==="mobile"){
   if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else{
   if(c.req.header("Origin")!==(seller?"https://velseller.pages.dev":"https://velshop.pages.dev")||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=(seller?/^velnox_provisional_seller=([a-f0-9]{64})$/:/^velnox_provisional=([a-f0-9]{64})$/).exec(c.req.header("Cookie")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Support-Owner");if(!U.test(owner??""))return fail(400,"VALIDATION_ERROR");
  let action="read",kind:string|null=null,reason:string|null=null,requestId:string|null=null;
  if(method==="POST"){
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   const r=change.safeParse(await c.req.json().catch(()=>null));if(!r.success)return fail(400,"VALIDATION_ERROR");
   action=r.data.action;
   if(seller&&action!=="acknowledge"||!seller&&action==="acknowledge")return fail(403,"FORBIDDEN");
   if(r.data.action==="request"){kind=r.data.kind;reason=r.data.reason;}else requestId=r.data.requestId;
  }
  const db=deps.database?.(e)??createNeonClient(e.AUTH_PROVISIONAL_DATABASE_URL,e.ENVIRONMENT);
  const data=(await db.query<{data:any}>("SELECT velnox_marketplace_auth.primary_order_support($1,$2,$3,$4,$5,$6,$7,$8) AS data",[await hashToken(token),surface,owner,id,action,kind,reason,requestId])).rows[0]?.data;
  if(data?.error)return fail(ERR[data.error]??503,ERR[data.error]?data.error:"MARKETPLACE_NOT_READY");
  if(!data||data.owner!==owner||data.orderId!==id||data.requestOnly!==true||data.testOnly!==false||data.paymentEnvironment!=="stripe_sandbox"||!Array.isArray(data.items)||data.items.length>2)return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json({success:true,data},{headers:safe});
 });
 return app;
}
export const primaryOrderSupportRoutes=createPrimaryOrderSupportRoutes();
