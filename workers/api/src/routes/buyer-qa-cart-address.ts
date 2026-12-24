/** QA buyer cart/address RPC router. No table read/write from this module.
 * Signed cookie JWT validation precedes parameterized SECURITY DEFINER RPCs;
 * every RPC independently verifies marker, actor, session, approved email and
 * current DB role. Stripe/checkout/media routes remain separate.
 */
import {Hono} from "hono";
import type {MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";
import {z} from "@velnox/validation";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {qaPasswordEmail} from "../modules/identity/qa-database.js";
import {identitySecret} from "../core/security/identity-policy.js";
import {verifyJwt} from "../core/security/jwt.js";
const SITE="https://velshop.pages.dev";
const U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const uuid=z.string().uuid().transform(x=>x.toLowerCase());
const addresses=z.object({
 addressId:uuid.optional(),label:z.string().trim().min(1).max(80),recipientName:z.string().trim().min(1).max(120),phone:z.string().trim().regex(/^[0-9+() -]{6,20}$/),
 line1:z.string().trim().min(1).max(250),line2:z.string().trim().max(250).nullable().optional(),subdistrict:z.string().trim().max(100).nullable().optional(),
 district:z.string().trim().max(100).nullable().optional(),province:z.string().trim().min(1).max(100),postalCode:z.string().trim().regex(/^\d{5}$/),country:z.literal("TH").optional(),
 latitude:z.number().finite().min(-90).max(90).nullable().optional(),longitude:z.number().finite().min(-180).max(180).nullable().optional(),isDefault:z.boolean().optional(),
}).strict().refine(a=>(a.latitude==null)===(a.longitude==null),"Latitude and longitude must be supplied together.");
const add=z.object({productId:uuid,variantId:uuid.nullable().optional(),quantity:z.number().int().min(1).max(99)}).strict();
const qty=z.object({quantity:z.number().int().min(1).max(99)}).strict();
const remove=z.object({itemId:uuid}).strict();
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const errors:Record<string,number>={VALIDATION_ERROR:400,NOT_FOUND:404,ADDRESS_IN_USE:409,ADDRESS_LIMIT:409,CART_LIMIT:409,CART_CHANGED:409,PRODUCT_UNAVAILABLE:409,STOCK_UNAVAILABLE:409};
const err=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Buyer cart/address request could not be completed."}},{status,headers});
const ok=(data:unknown,status=200)=>Response.json({success:true,data},{status,headers});
type Actor=[string,string,string,string];
type Scope={Bindings:Bindings;Variables:Variables&{cartAddressActor:Actor}};
const paths=["/cart","/cart/add","/cart/remove","/cart/item/:id","/addresses","/addresses/create","/addresses/:id"];
export function createBuyerQaCartAddressRoutes({database=(env:Bindings)=>createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT)}:{database?:(env:Bindings)=>IDatabaseClient}={}){
 const routes=new Hono<Scope>();
 const guard:MiddlewareHandler<Scope>=async(c,next)=>{
  const env=c.env,email=qaPasswordEmail(env),marker=env.AUTH_QA_DB_MARKER;
  if(env.ENVIRONMENT!=="qa"||env.BUYER_QA_CART_ADDRESS_ENABLED!=="1"||!email||!marker||!env.DATABASE_URL)return err(503,"BUYER_QA_NOT_READY");
  if(c.req.header("Origin")!==SITE||c.req.header("Sec-Fetch-Site")==="cross-site"||c.req.header("Authorization"))return err(403,"FORBIDDEN");
  const cookies=(c.req.header("Cookie")||"").split(";").map(v=>v.trim()).filter(v=>/^velnox_session=[A-Za-z0-9._~-]{1,4096}$/.test(v));
  if(cookies.length!==1)return err(401,"UNAUTHORIZED");
  let key:string;try{key=identitySecret(env);}catch{return err(503,"BUYER_QA_NOT_READY");}
  try{
   const jwt=await verifyJwt(cookies[0]!.slice("velnox_session=".length),key);
   if(jwt.type!=="access"||jwt.iss!=="velnox-api"||jwt.aud!=="velnox-marketplace"||jwt.role!=="customer"||typeof jwt.sub!=="string"||!U.test(jwt.sub)||
    typeof jwt.sid!=="string"||!U.test(jwt.sid)||typeof jwt.email!=="string"||jwt.email.toLowerCase()!==email)return err(401,"UNAUTHORIZED");
   c.set("cartAddressActor",[marker,jwt.sub,jwt.sid,email]);
  }catch{return err(401,"UNAUTHORIZED");}
  if(["POST","PUT"].includes(c.req.method)&&!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")||""))return err(415,"VALIDATION_ERROR");
  return next();
 };
 for(const path of paths)routes.use(path,guard,bodyLimit({maxSize:16384,onError:()=>err(413,"PAYLOAD_TOO_LARGE")}));
 // Any SQL mismatch/failure is a closed generic response, never expose schema,
 // raw parameters, address or token in errors/logs.
 routes.onError(()=>err(503,"BUYER_QA_UNAVAILABLE"));
 async function rpc(c:any,sql:string,args:unknown[]=[],status=200){
  try{
   const data=(await database(c.env).query<{data:any}>(sql,[...c.get("cartAddressActor"),...args])).rows[0]?.data;
   if(!data)return err(401,"UNAUTHORIZED");
   if(data.error)return err(errors[data.error]??503,errors[data.error]?data.error:"BUYER_QA_UNAVAILABLE");
   return ok(data,status);
  }catch{return err(503,"BUYER_QA_UNAVAILABLE");}
 }
 routes.get("/addresses",c=>rpc(c,"SELECT public.buyer_qa_addresses($1,$2,$3,$4) AS data"));
 routes.post("/addresses/create",async c=>{
  const check=addresses.safeParse(await c.req.json().catch(()=>null));if(!check.success)return err(400,"VALIDATION_ERROR");
  const {addressId,...value}=check.data;
  return addressId?rpc(c,"SELECT public.buyer_qa_address_update($1,$2,$3,$4,$5,$6::jsonb) AS data",[addressId,JSON.stringify(value)])
    :rpc(c,"SELECT public.buyer_qa_address_create($1,$2,$3,$4,$5::jsonb) AS data",[JSON.stringify(value)],201);
 });
 routes.delete("/addresses/:id",c=>{
  const check=uuid.safeParse(c.req.param("id"));return check.success?rpc(c,"SELECT public.buyer_qa_address_delete($1,$2,$3,$4,$5) AS data",[check.data]):err(404,"NOT_FOUND");
 });
 routes.get("/cart",c=>rpc(c,"SELECT public.buyer_qa_cart($1,$2,$3,$4) AS data"));
 routes.post("/cart/add",async c=>{
  const check=add.safeParse(await c.req.json().catch(()=>null));if(!check.success)return err(400,"VALIDATION_ERROR");
  const a=check.data;return rpc(c,"SELECT public.buyer_qa_cart_add($1,$2,$3,$4,$5,$6,$7) AS data",[a.productId,a.variantId??null,a.quantity]);
 });
 routes.put("/cart/item/:id",async c=>{
  const id=uuid.safeParse(c.req.param("id")),check=qty.safeParse(await c.req.json().catch(()=>null));
  return id.success&&check.success?rpc(c,"SELECT public.buyer_qa_cart_quantity($1,$2,$3,$4,$5,$6) AS data",[id.data,check.data.quantity]):err(400,"VALIDATION_ERROR");
 });
 routes.delete("/cart/item/:id",c=>{
  const id=uuid.safeParse(c.req.param("id"));return id.success?rpc(c,"SELECT public.buyer_qa_cart_remove($1,$2,$3,$4,$5) AS data",[id.data]):err(404,"NOT_FOUND");
 });
 routes.post("/cart/remove",async c=>{
  const check=remove.safeParse(await c.req.json().catch(()=>null));
  return check.success?rpc(c,"SELECT public.buyer_qa_cart_remove($1,$2,$3,$4,$5) AS data",[check.data.itemId]):err(400,"VALIDATION_ERROR");
 });
 return routes;
}
export const buyerQaCartAddressRoutes=createBuyerQaCartAddressRoutes();
