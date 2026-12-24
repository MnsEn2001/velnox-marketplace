/** Canonical marketplace cart and address RPCs; both client surfaces. */
import {Hono} from "hono";
import type {MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";
import {z} from "@velnox/validation";
import type {Bindings,Variables} from "../types.js";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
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
const paths=["/:surface/cart","/:surface/cart/add","/:surface/cart/remove","/:surface/cart/item/:id","/:surface/addresses","/:surface/addresses/create","/:surface/addresses/:id"];
export function createPrimaryBuyerCartAddressRoutes({database=(env:Bindings)=>createNeonClient(env.AUTH_PROVISIONAL_DATABASE_URL!,env.ENVIRONMENT)}:{database?:(env:Bindings)=>IDatabaseClient}={}){
 const routes=new Hono<Scope>();
 const guard:MiddlewareHandler<Scope>=async(c,next)=>{
  const env=c.env,surface=c.req.param("surface");
  if(env.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||env.PRIMARY_BUYER_CART_ADDRESS_ENABLED!=="1"||!env.AUTH_PROVISIONAL_DATABASE_URL)return err(503,"MARKETPLACE_NOT_READY");
  if(new URL(c.req.url).origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Buyer-Gateway")!=="1")return err(403,"FORBIDDEN");
  let token:string|undefined;
  if(surface==="web"){
    if(c.req.header("Origin")!==SITE||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return err(403,"FORBIDDEN");
    token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }else if(surface==="mobile"){
    if(c.req.header("Origin")||c.req.header("Cookie"))return err(403,"FORBIDDEN");
    token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }else return err(404,"NOT_FOUND");
  if(!token)return err(401,"UNAUTHORIZED");
  const expected=c.req.header("X-Velnox-Commerce-Owner");
  if((surface==="web"||expected!==undefined)&&(!expected||!U.test(expected)||expected!==expected.toLowerCase()))return err(400,"VALIDATION_ERROR");
  const digest=await hashToken(token);
  try{
   const principal=(await database(env).query<{user_id:string}>("SELECT user_id FROM velnox_marketplace_auth.principal($1,$2)",[digest,surface])).rows[0];
   if(!principal||!U.test(principal.user_id))return err(401,"UNAUTHORIZED");
   if(expected!==undefined&&principal.user_id!==expected)return err(403,"FORBIDDEN");
   c.set("cartAddressActor",[digest,principal.user_id,surface,"marketplace"]);
  }catch{return err(503,"MARKETPLACE_UNAVAILABLE");}
  if(["POST","PUT"].includes(c.req.method)&&!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")||""))return err(415,"VALIDATION_ERROR");
  return next();
 };
 for(const path of paths)routes.use(path,guard,bodyLimit({maxSize:16384,onError:()=>err(413,"PAYLOAD_TOO_LARGE")}));
 // Any SQL mismatch/failure is a closed generic response, never expose schema,
 // raw parameters, address or token in errors/logs.
 routes.onError(()=>err(503,"MARKETPLACE_UNAVAILABLE"));
 async function rpc(c:any,sql:string,args:unknown[]=[],status=200){
  try{
   const data=(await database(c.env).query<{data:any}>(sql,[...c.get("cartAddressActor"),...args])).rows[0]?.data;
   if(!data)return err(401,"UNAUTHORIZED");
   if(data.error)return err(errors[data.error]??503,errors[data.error]?data.error:"MARKETPLACE_UNAVAILABLE");
   return ok(data,status);
  }catch{return err(503,"MARKETPLACE_UNAVAILABLE");}
 }
 routes.get("/:surface/addresses",c=>rpc(c,"SELECT velnox_marketplace_auth.buyer_addresses($1,$2,$3,$4) AS data"));
 routes.post("/:surface/addresses/create",async c=>{
  const check=addresses.safeParse(await c.req.json().catch(()=>null));if(!check.success)return err(400,"VALIDATION_ERROR");
  const {addressId,...value}=check.data;
  return addressId?rpc(c,"SELECT velnox_marketplace_auth.buyer_address_update($1,$2,$3,$4,$5,$6::jsonb) AS data",[addressId,JSON.stringify(value)])
    :rpc(c,"SELECT velnox_marketplace_auth.buyer_address_create($1,$2,$3,$4,$5::jsonb) AS data",[JSON.stringify(value)],201);
 });
 routes.delete("/:surface/addresses/:id",c=>{
  const check=uuid.safeParse(c.req.param("id"));return check.success?rpc(c,"SELECT velnox_marketplace_auth.buyer_address_delete($1,$2,$3,$4,$5) AS data",[check.data]):err(404,"NOT_FOUND");
 });
 routes.get("/:surface/cart",c=>rpc(c,"SELECT velnox_marketplace_auth.buyer_cart($1,$2,$3,$4) AS data"));
 routes.post("/:surface/cart/add",async c=>{
  const check=add.safeParse(await c.req.json().catch(()=>null));if(!check.success)return err(400,"VALIDATION_ERROR");
  const a=check.data;return rpc(c,"SELECT velnox_marketplace_auth.buyer_cart_add($1,$2,$3,$4,$5,$6,$7) AS data",[a.productId,a.variantId??null,a.quantity]);
 });
 routes.put("/:surface/cart/item/:id",async c=>{
  const id=uuid.safeParse(c.req.param("id")),check=qty.safeParse(await c.req.json().catch(()=>null));
  return id.success&&check.success?rpc(c,"SELECT velnox_marketplace_auth.buyer_cart_quantity($1,$2,$3,$4,$5,$6) AS data",[id.data,check.data.quantity]):err(400,"VALIDATION_ERROR");
 });
 routes.delete("/:surface/cart/item/:id",c=>{
  const id=uuid.safeParse(c.req.param("id"));return id.success?rpc(c,"SELECT velnox_marketplace_auth.buyer_cart_remove($1,$2,$3,$4,$5) AS data",[id.data]):err(404,"NOT_FOUND");
 });
 routes.post("/:surface/cart/remove",async c=>{
  const check=remove.safeParse(await c.req.json().catch(()=>null));
  return check.success?rpc(c,"SELECT velnox_marketplace_auth.buyer_cart_remove($1,$2,$3,$4,$5) AS data",[check.data.itemId]):err(400,"VALIDATION_ERROR");
 });
 return routes;
}
export const primaryBuyerCartAddressRoutes=createPrimaryBuyerCartAddressRoutes();
