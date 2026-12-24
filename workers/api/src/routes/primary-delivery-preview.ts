import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import {parseQuoteRequest,parseTestQuoteRequest} from "../modules/shipping/buyer-shipping.js";
import type {Bindings,Variables} from "../types.js";
const site="https://velshop.pages.dev",headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Delivery preview unavailable."}},{status,headers});
const ok=(data:unknown)=>Response.json({success:true,data},{headers});
const errors:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,INVALID_CART:400,INVALID_SELECTION:400,ADDRESS_NOT_FOUND:404,
 DESTINATION_UNSUPPORTED:422,CART_CHANGED:409,INVALID_PRICE:409,STOCK_UNAVAILABLE:409,NO_DELIVERY_OFFERS:422,OFFER_UNAVAILABLE:409};
export function createPrimaryDeliveryPreviewRoutes({database=(env:Bindings)=>createNeonClient(env.AUTH_PROVISIONAL_DATABASE_URL!,env.ENVIRONMENT)}:{database?:(env:Bindings)=>IDatabaseClient}={}){
 const routes=new Hono<{Bindings:Bindings;Variables:Variables}>();
 routes.use("*",bodyLimit({maxSize:16384,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}));
 routes.post("/:surface/shipping/:operation",async c=>{
  const env=c.env,surface=c.req.param("surface"),operation=c.req.param("operation");
  if(operation!=="quote"&&operation!=="review"&&operation!=="test-review")return fail(404,"NOT_FOUND");
  const isTest=operation==="test-review";
  if(isTest&&env.PRIMARY_TEST_DELIVERY_PREVIEW_ENABLED!=="1")return fail(503,"MARKETPLACE_NOT_READY");
  if(operation==="review"&&env.PRIMARY_DELIVERY_REVIEW_ENABLED!=="1")return fail(503,"MARKETPLACE_NOT_READY");
  if(env.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||env.PRIMARY_DELIVERY_PREVIEW_ENABLED!=="1"||!env.AUTH_PROVISIONAL_DATABASE_URL)return fail(503,"MARKETPLACE_NOT_READY");
  if(new URL(c.req.url).origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Buyer-Gateway")!=="1")return fail(403,"FORBIDDEN");
  let token:string|undefined;
  if(surface==="web"){
   if(c.req.header("Origin")!==site||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }else if(surface==="mobile"){
   if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else return fail(404,"NOT_FOUND");
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Commerce-Owner");
  if((surface==="web"||owner!==undefined)&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??""))return fail(400,"VALIDATION_ERROR");
  if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
  const checked=(isTest?parseTestQuoteRequest:parseQuoteRequest)(await c.req.json().catch(()=>null));
  if(!checked.success)return fail(400,"VALIDATION_ERROR");
  const r=checked.data;
  try{
   const digest=await hashToken(token);
   const args=[r.addressId,r.cartItemIds??null,r.buyNow?.productId??null,r.buyNow?.variantId??null,r.buyNow?.quantity??null,JSON.stringify(r.selections)];
   const data=(await database(env).query<{data:any}>(owner?"SELECT velnox_marketplace_auth.primary_delivery_preview_owned($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) AS data":isTest?"SELECT velnox_marketplace_auth.primary_test_delivery_preview($1,$2,$3,$4,$5,$6,$7,$8::jsonb) AS data":operation==="review"?"SELECT velnox_marketplace_auth.primary_delivery_review($1,$2,$3,$4,$5,$6,$7,$8::jsonb) AS data":"SELECT velnox_marketplace_auth.primary_delivery_preview($1,$2,$3,$4,$5,$6,$7,$8::jsonb) AS data",
    owner?[digest,surface,owner,operation,...args]:[digest,surface,...args])).rows[0]?.data;
   if(data?.error)return fail(errors[data.error]??503,errors[data.error]?data.error:"MARKETPLACE_UNAVAILABLE");
   if(owner&&data?.owner!==owner)return fail(503,"MARKETPLACE_UNAVAILABLE");
   if(!data||data.previewOnly!==true||data.checkoutReady!==false||data.testOnly!==isTest||(isTest&&data.shippingEnvironment!=="simulation")||data.quoteId!==null)return fail(503,"MARKETPLACE_UNAVAILABLE");
   return ok(data);
  }catch{return fail(503,"MARKETPLACE_UNAVAILABLE");}
 });
 return routes;
}
export const primaryDeliveryPreviewRoutes=createPrimaryDeliveryPreviewRoutes();
