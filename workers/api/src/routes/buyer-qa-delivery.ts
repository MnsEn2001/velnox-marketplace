// Primary-safe prelaunch display quote. Deliberately never creates an order.
import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {identitySecret} from "../core/security/identity-policy.js";
import {verifyJwt} from "../core/security/jwt.js";
import {qaPasswordEmail} from "../modules/identity/qa-database.js";
import {parseQuoteRequest} from "../modules/shipping/buyer-shipping.js";
const ORIGIN="https://velshop.pages.dev";
const PATH="/shipping/quote";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const response=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const fail=(status:number,code:string,message:string)=>response(status,{success:false,error:{code,message}});
const errors:Record<string,[number,string]>={
 UNAUTHORIZED:[401,"Authentication required."],INVALID_CART:[400,"Select a valid cart."],INVALID_SELECTION:[400,"Choose one carrier per store."],
 ADDRESS_NOT_FOUND:[404,"Select your own address."],DESTINATION_UNSUPPORTED:[422,"Delivery is not available for this address."],
 CART_CHANGED:[409,"Cart selection is no longer available."],INVALID_PRICE:[409,"Invalid current price."],STOCK_UNAVAILABLE:[409,"Requested stock is unavailable."],
 NO_DELIVERY_OFFERS:[422,"No prelaunch delivery offer for one or more stores."],OFFER_UNAVAILABLE:[409,"Selected delivery option has expired."],RATE_LIMITED:[429,"Please try again later."],
};
export function createBuyerQaDeliveryRoutes(database:(env:Bindings)=>IDatabaseClient=env=>createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT)){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.use(PATH,async(c,next)=>{
  if(c.env?.ENVIRONMENT!=="qa"||c.env.BUYER_QA_DELIVERY_ENABLED!=="1"||!qaPasswordEmail(c.env)||!c.env.DATABASE_URL)return fail(503,"UNAVAILABLE","Delivery is not enabled.");
  if(c.req.header("Origin")!==ORIGIN||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN","Origin or credential not allowed.");
  const cookies=(c.req.header("Cookie")||"").split(";").map(v=>v.trim()).filter(v=>/^velnox_session=[A-Za-z0-9._~-]{1,4096}$/.test(v));
  if(cookies.length!==1)return fail(401,"UNAUTHORIZED","Authentication required.");
  let key:string;try{key=identitySecret(c.env);}catch{return fail(503,"UNAVAILABLE","Delivery is not enabled.");}
  try{
   const jwt=await verifyJwt(cookies[0]!.slice("velnox_session=".length),key);
   if(jwt.type!=="access"||jwt.iss!=="velnox-api"||jwt.aud!=="velnox-marketplace"||jwt.role!=="customer"||
    !UUID.test(jwt.sub)||typeof jwt.sid!=="string"||!UUID.test(jwt.sid)||typeof jwt.email!=="string"||jwt.email.toLowerCase()!==qaPasswordEmail(c.env))return fail(401,"UNAUTHORIZED","Authentication required.");
   c.set("user",jwt);
  }catch{return fail(401,"UNAUTHORIZED","Authentication required.");}
  await next();
 });
 app.use(PATH,bodyLimit({maxSize:16384,onError:()=>fail(413,"PAYLOAD_TOO_LARGE","Request too large.")}));
 app.post(PATH,async(c)=>{
   if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR","Expected JSON.");
   const input=parseQuoteRequest(await c.req.json().catch(()=>null));
   if(!input.success)return fail(400,"VALIDATION_ERROR","Invalid delivery quote request.");
   const buyer=c.get("user"),r=input.data;
   try{
     const x=await database(c.env).query<{data:any}>("SELECT public.buyer_qa_delivery_quote($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS data",
     [c.env.AUTH_QA_DB_MARKER,buyer.sub,buyer.sid,qaPasswordEmail(c.env),r.addressId,r.cartItemIds??null,r.buyNow?.productId??null,r.buyNow?.variantId??null,r.buyNow?.quantity??null,JSON.stringify(r.selections)]);
     const d=x.rows[0]?.data;
     if(d?.error){const reason=errors[d.error];return reason?fail(reason[0],d.error,reason[1]):fail(503,"UNAVAILABLE","Delivery quote is unavailable.");}
     if(!d||d.method!=="buyer_selected_carrier"||d.testOnly!==true||!Array.isArray(d.shops))return fail(503,"UNAVAILABLE","Delivery quote is unavailable.");
     return response(200,{success:true,data:d});
   }catch{return fail(503,"UNAVAILABLE","Delivery quote is unavailable.");}
 });
 return app;
}
export const buyerQaDeliveryRoutes=createBuyerQaDeliveryRoutes();
