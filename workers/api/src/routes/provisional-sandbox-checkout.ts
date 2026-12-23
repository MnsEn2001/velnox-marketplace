import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {ProvisionalSandboxBoundary} from "../modules/finance/provisional-sandbox-boundary.js";
import {ProvisionalSandboxOrders} from "../modules/finance/provisional-sandbox-orders.js";
import {SandboxCheckoutError,StripeSandboxClient,verifySandboxWebhook} from "../modules/finance/stripe-sandbox-gateway.js";

const origin="https://velshop.pages.dev",privateOrigin="https://velnox-identity.internal";
const summary={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const reject=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Sandbox checkout request could not be completed."}},{status,headers:summary});
const ok=(data:unknown)=>Response.json({success:true,data},{headers:summary});
const config=(e:Bindings)=>e.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"&&e.PROVISIONAL_SANDBOX_CHECKOUT_ENABLED==="1"&&e.STRIPE_MODE==="test"&&
 typeof e.PROVISIONAL_SANDBOX_DATABASE_URL==="string"&&e.PROVISIONAL_SANDBOX_DATABASE_URL!==e.DATABASE_URL&&
 e.PROVISIONAL_SANDBOX_DATABASE_URL!==e.AUTH_PROVISIONAL_DATABASE_URL&&
 /^rk_test_[A-Za-z0-9]+$/.test(e.PROVISIONAL_SANDBOX_STRIPE_KEY??"")&&
 /^acct_[A-Za-z0-9]+$/.test(e.PROVISIONAL_SANDBOX_STRIPE_ACCOUNT??"")&&
 /^pmc_[A-Za-z0-9]+$/.test(e.PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG??"")&&
 /^whsec_[A-Za-z0-9]{16,}$/.test(e.PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET??"");

export function createProvisionalSandboxRoutes(deps:{database?:(e:Bindings)=>IDatabaseClient;send?:(input:string,init:RequestInit)=>Promise<Response>}={}) {
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 const db=deps.database??(e=>createNeonClient(e.PROVISIONAL_SANDBOX_DATABASE_URL!,e.ENVIRONMENT));
 const send=deps.send??globalThis.fetch.bind(globalThis);
 const verifyProvider=async(e:Bindings)=>{
   const headers={Authorization:"Bearer "+e.PROVISIONAL_SANDBOX_STRIPE_KEY!};
   const get=async<T>(path:string):Promise<T|null>=>{
     const controller=new AbortController();const deadline=setTimeout(()=>controller.abort(),5000);
     try{const res=await send("https://api.stripe.com"+path,{headers,redirect:"error",signal:controller.signal});
       return res.ok?await res.json() as T:null;
     }finally{clearTimeout(deadline);}
   };
   type Account={object?:string;id:string;charges_enabled?:boolean};
   type Method={object?:string;id:string;livemode?:boolean;active?:boolean;card?:{available?:boolean;display_preference?:{value?:string}}};
   const [account,method]=await Promise.all([get<Account>("/v1/account"),get<Method>("/v1/payment_method_configurations/"+e.PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG)]);
   if(account?.object!=="account"||account.id!==e.PROVISIONAL_SANDBOX_STRIPE_ACCOUNT||account.charges_enabled!==true||
      method?.object!=="payment_method_configuration"||method.id!==e.PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG||
      method.livemode!==false||method.active!==true||method.card?.available!==true||method.card?.display_preference?.value!=="on")return null;
   return {verified:true,livemode:false,chargesEnabled:true,accountId:account.id,paymentMethodConfiguration:method.id} as const;
 };
 function services(e:Bindings){
   const d=db(e),secret=e.PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET!;
   const boundary=new ProvisionalSandboxBoundary(d,{enabled:true,stripeMode:e.STRIPE_MODE,restrictedKey:e.PROVISIONAL_SANDBOX_STRIPE_KEY,
     webhookSecret:secret,expectedAccountId:e.PROVISIONAL_SANDBOX_STRIPE_ACCOUNT,paymentMethodConfiguration:e.PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG,
     verifyProvider:()=>verifyProvider(e)});
   const stripe=new StripeSandboxClient(e.PROVISIONAL_SANDBOX_STRIPE_KEY!,e.PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG!,send,"provisional");
   return {orders:new ProvisionalSandboxOrders(d,boundary,stripe,secret,e.PROVISIONAL_SANDBOX_STRIPE_ACCOUNT!,async(tx,event)=>{
     await tx.query("SELECT velnox_provisional_seller.record_test_credit($1,$2,$3,$4,$5)",
        [event.batchId,event.eventId,event.sessionId,event.paymentIntentId,event.amountSatang]);
   }),boundary};
 }
 app.onError((e)=>e instanceof SandboxCheckoutError?reject(e.status,e.code):reject(503,"SANDBOX_UNAVAILABLE"));
 app.use("*",bodyLimit({maxSize:65536,onError:()=>reject(413,"PAYLOAD_TOO_LARGE")}));
 app.all("/:surface/:operation",async c=>{
   const {surface,operation}=c.req.param();
   const url=new URL(c.req.url);
   if(url.origin!==privateOrigin||url.search||c.req.header("X-Velnox-Provisional-Sandbox-Gateway")!=="1")return reject(403,"FORBIDDEN");
   if(surface==="stripe"&&operation==="webhook"){
     if(c.req.method!=="POST")return reject(405,"METHOD_NOT_ALLOWED");
     if(!config(c.env))return reject(503,"SANDBOX_UNAVAILABLE");
     if(c.req.header("Cookie")||c.req.header("Authorization")||c.req.header("Origin"))return reject(403,"FORBIDDEN");
     const raw=await c.req.text(),sig=c.req.header("Stripe-Signature");
     const event=await verifySandboxWebhook(raw,sig,c.env.PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET!);
     if(!event)return ok({testOnly:true});
     const account=(JSON.parse(raw) as {account?:unknown}).account;
     if(account!==undefined&&account!==c.env.PROVISIONAL_SANDBOX_STRIPE_ACCOUNT)return reject(400,"STRIPE_ACCOUNT_MISMATCH");
     // Provider suspension or account mismatch keeps the event unacknowledged for retry/operator review.
     if(!await verifyProvider(c.env).catch(()=>null))return reject(503,"SANDBOX_UNAVAILABLE");
     await services(c.env).orders.webhook(raw,sig);
     return ok({testOnly:true});
   }
   if((surface!=="web"&&surface!=="mobile")||!["status","cart","delivery","quote","start","order"].includes(operation))return reject(404,"NOT_FOUND");
   if(c.req.method!==(operation==="status"?"GET":"POST"))return reject(405,"METHOD_NOT_ALLOWED");
   if(!config(c.env))return reject(503,"SANDBOX_UNAVAILABLE");
   const cookie=c.req.header("Cookie"), auth=c.req.header("Authorization");
   let token:string|undefined;
   if(surface==="web"){
     if(c.req.header("Origin")!==origin||auth)return reject(403,"FORBIDDEN");
     token=/^velnox_provisional=([0-9a-f]{64})$/.exec(cookie??"")?.[1];
   }else{
     if(cookie||c.req.header("Origin"))return reject(403,"FORBIDDEN");
     token=/^Bearer ([0-9a-f]{64})$/.exec(auth??"")?.[1];
   }
   if(!token)return reject(401,"PROVISIONAL_SESSION_REQUIRED");
   const {orders,boundary}=services(c.env);
   if(operation==="status"){
      await boundary.liveLease(token,surface,true);
      return ok({enabled:true,testOnly:true,currency:"THB",scope:"one-product"});
   }
   if(!/^application\/json(?:;|$)/i.test(c.req.header("Content-Type")??""))return reject(400,"INVALID_INPUT");
   const raw=await c.req.text();
   if(new TextEncoder().encode(raw).length>4096)return reject(413,"PAYLOAD_TOO_LARGE");
   let input:any;try{input=JSON.parse(raw);}catch{return reject(400,"INVALID_INPUT");}
   const fields=operation==="start"?["quoteId"]:operation==="order"?["orderId"]:
      ["productId","quantity",...(operation==="cart"?[]:operation==="delivery"?["postalCode"]:["postalCode","rateId"])];
   if(input===null||typeof input!=="object"||Array.isArray(input)||input.sandbox!==true||
      Object.keys(input).length!==fields.length+1||!fields.every(f=>Object.hasOwn(input,f)))return reject(400,"INVALID_INPUT");
   const user={token,surface,sandbox:true} as const;
   if(operation==="start")return ok(await orders.start(user,input.quoteId));
   if(operation==="order")return ok(await orders.status(user,input.orderId));
   const a={...user,productId:input.productId,quantity:input.quantity};
   if(operation==="cart")return ok(await orders.putCart(a));
   if(operation==="delivery")return ok(await orders.deliveryChoices(a,input.postalCode));
   return ok(await orders.quote(a,{rateId:input.rateId,postalCode:input.postalCode}));
 });
 return app;
}
export const provisionalSandboxRoutes=createProvisionalSandboxRoutes();
