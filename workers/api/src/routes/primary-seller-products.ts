import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {z} from "@velnox/validation";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import type {Bindings,Variables} from "../types.js";

const site="https://velseller.pages.dev";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const err=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Seller product request could not be completed."}},{status,headers});
const ok=(data:unknown,status=200)=>Response.json({success:true,data},{status,headers});
const U=z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i).transform(s=>s.toLowerCase());
const qty=z.number().int().min(0).max(1_000_000);
const money=z.number().int().min(1).max(100_000_000);
const draft=z.object({categoryId:U,name:z.string().trim().min(1).max(160),description:z.string().max(4000).default(""),
 priceBaht:money,originalPriceBaht:money.nullable().optional(),totalQuantity:qty}).strict()
 .refine(x=>x.originalPriceBaht==null||x.originalPriceBaht>=x.priceBaht);
const stock=z.object({totalQuantity:qty}).strict();
const edit=z.object({revision:z.string().regex(/^[a-f0-9]{64}$/),categoryId:U,name:z.string().trim().min(1).max(160),description:z.string().max(4000),priceBaht:money,originalPriceBaht:money.nullable()}).strict().refine(x=>x.originalPriceBaht===null||x.originalPriceBaht>=x.priceBaht);
const variants=z.object({revision:z.string().regex(/^[a-f0-9]{64}$/),variants:z.array(z.object({id:U.nullable(),name:z.string().trim().min(1).max(160),sku:z.string().trim().min(1).max(80).nullable(),priceBaht:money,stock:qty}).strict()).min(1).max(50)}).strict();
const shopEdit=z.object({revision:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().trim().min(1).max(160).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)),description:z.string().max(4000)}).strict();
const conflict=new Set(["SHOP_CHANGED","DRAFT_LIMIT","PRODUCT_NOT_EDITABLE","STOCK_RESERVED","VARIANTS_REQUIRED","PRODUCT_NOT_READY","PRODUCT_CHANGED"]);
type Scope={Bindings:Bindings;Variables:Variables&{productDigest:string;productShop:string}};
export function createPrimarySellerProductRoutes({database=(env:Bindings)=>createNeonClient(env.AUTH_PROVISIONAL_DATABASE_URL!,env.ENVIRONMENT)}:{database?:(env:Bindings)=>IDatabaseClient}={}){
 const routes=new Hono<Scope>();
 routes.use("*",async(c,next)=>{
  const env=c.env;
  if(env.AUTH_PRIMARY_MARKETPLACE_ENABLED!=="1"||env.AUTH_PROVISIONAL_SELLER_WEB!=="1"||env.PRIMARY_SELLER_PRODUCTS_ENABLED!=="1"||
    !env.AUTH_PROVISIONAL_DATABASE_URL)return err(503,"MARKETPLACE_NOT_READY");
  if(new URL(c.req.url).origin!=="https://velnox-identity.internal"||c.req.header("X-Velnox-Primary-Seller-Gateway")!=="1"||
    c.req.header("Origin")!==site||c.req.header("Authorization"))return err(403,"FORBIDDEN");
  const token=/^velnox_provisional_seller=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  if(!token)return err(401,"UNAUTHORIZED");
  const shop=c.req.header("X-Velnox-Seller-Product-Shop"),expected=U.safeParse(shop);
  if(!expected.success||shop!==expected.data)return err(400,"VALIDATION_ERROR");
  c.set("productShop",expected.data);
  c.set("productDigest",await hashToken(token));
  return next();
 },bodyLimit({maxSize:20000,onError:()=>err(413,"PAYLOAD_TOO_LARGE")}));
 routes.onError(()=>err(503,"MARKETPLACE_UNAVAILABLE"));
 async function rpc(c:any,sql:string,args:unknown[]=[],status=200){
  try{
   const data=(await database(c.env).query<{data:any}>(sql,[c.get("productDigest"),...args])).rows[0]?.data;
   if(data==null)return err(401,"UNAUTHORIZED");
   if(data.error==="NOT_FOUND")return err(404,"NOT_FOUND");
   if(data.error==="VALIDATION_ERROR")return err(400,"VALIDATION_ERROR");
   if(conflict.has(data.error))return err(409,data.error);
   if(data.error)return err(503,"MARKETPLACE_UNAVAILABLE");
   return ok(data,status);
  }catch{return err(503,"MARKETPLACE_UNAVAILABLE");}
 }
 function media(c:any){return /^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??"");}
 routes.get("/shops/:id/profile",c=>{
  const id=U.safeParse(c.req.param("id"));
  if(!id.success)return err(400,"VALIDATION_ERROR");
  if(id.data!==c.get("productShop"))return err(404,"NOT_FOUND");
  return rpc(c,"SELECT velnox_marketplace_auth.seller_shop_profile_owned($1,$2,'read',NULL,NULL,NULL) AS data",[id.data]);
 });
 routes.patch("/shops/:id/profile",async c=>{
  if(!media(c))return err(415,"VALIDATION_ERROR");
  const id=U.safeParse(c.req.param("id")),body=shopEdit.safeParse(await c.req.json().catch(()=>null));
  if(!id.success||!body.success)return err(400,"VALIDATION_ERROR");
  if(id.data!==c.get("productShop"))return err(404,"NOT_FOUND");
  return rpc(c,"SELECT velnox_marketplace_auth.seller_shop_profile_owned($1,$2,'edit',$3,$4,$5) AS data",[id.data,body.data.revision,body.data.name,body.data.description]);
 });
 routes.get("/categories",c=>rpc(c,"SELECT velnox_marketplace_auth.seller_product_categories_owned($1,$2) AS data",[c.get("productShop")]));
 routes.get("/products",c=>rpc(c,"SELECT velnox_marketplace_auth.seller_products_owned($1,$2) AS data",[c.get("productShop")]));
 routes.post("/shops/:id/drafts",async c=>{
  if(!media(c))return err(415,"VALIDATION_ERROR");
  const id=U.safeParse(c.req.param("id")),body=draft.safeParse(await c.req.json().catch(()=>null));
  if(!id.success||!body.success)return err(400,"VALIDATION_ERROR");
  if(id.data!==c.get("productShop"))return err(404,"NOT_FOUND");
  const d=body.data;
  return rpc(c,"SELECT velnox_marketplace_auth.seller_product_draft($1,$2,$3,$4,$5,$6,$7,$8) AS data",
   [id.data,d.categoryId,d.name,d.description,d.priceBaht*100,d.originalPriceBaht==null?null:d.originalPriceBaht*100,d.totalQuantity],201);
 });
 routes.patch("/products/:id/details",async c=>{
  if(!media(c))return err(415,"VALIDATION_ERROR");
  const id=U.safeParse(c.req.param("id")),body=edit.safeParse(await c.req.json().catch(()=>null));
  if(!id.success||!body.success)return err(400,"VALIDATION_ERROR");
  const d=body.data;
  return rpc(c,"SELECT velnox_marketplace_auth.seller_product_edit_owned($1,$2,$3,$4,$5,$6,$7,$8,$9) AS data",
   [c.get("productShop"),id.data,d.revision,d.categoryId,d.name,d.description,d.priceBaht*100,d.originalPriceBaht===null?null:d.originalPriceBaht*100]);
 });
 routes.patch("/products/:id/variants",async c=>{
  if(!media(c))return err(415,"VALIDATION_ERROR");
  const id=U.safeParse(c.req.param("id")),body=variants.safeParse(await c.req.json().catch(()=>null));
  if(!id.success||!body.success)return err(400,"VALIDATION_ERROR");
  return rpc(c,"SELECT velnox_marketplace_auth.seller_product_variants_owned($1,$2,$3,$4,$5::jsonb) AS data",
   [c.get("productShop"),id.data,body.data.revision,JSON.stringify(body.data.variants)]);
 });
 routes.patch("/products/:id/stock",async c=>{
  if(!media(c))return err(415,"VALIDATION_ERROR");
  const id=U.safeParse(c.req.param("id")),body=stock.safeParse(await c.req.json().catch(()=>null));
  return id.success&&body.success?rpc(c,"SELECT velnox_marketplace_auth.seller_product_change_owned($1,$2,$3,'stock',$4) AS data",
   [c.get("productShop"),id.data,body.data.totalQuantity]):err(400,"VALIDATION_ERROR");
 });
 routes.post("/products/:id/submit-review",async c=>{
  const id=U.safeParse(c.req.param("id"));
  if(await c.req.text())return err(400,"VALIDATION_ERROR");
  return id.success?rpc(c,"SELECT velnox_marketplace_auth.seller_product_change_owned($1,$2,$3,'submit',NULL) AS data",[c.get("productShop"),id.data]):err(404,"NOT_FOUND");
 });
 return routes;
}
export const primarySellerProductRoutes=createPrimarySellerProductRoutes();
