import {decodeSellerSession} from "@velnox/shared/lib/provisional-seller";
const prefix="/api/auth/provisional-seller";
export const canonicalSeller=()=>typeof window!=="undefined"&&window.location.origin==="https://velseller.pages.dev";
export const id=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const integer=(value:unknown,min:number,max:number):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=min&&value<=max;
const obj=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
export function dataOf(x:unknown):unknown{const o=obj(x);return o?.success===true?o.data:null;}
export function primarySession(x:unknown){const s=decodeSellerSession(x);return s?.accountType==="marketplace"&&s.shop.status==="active"&&id(s.shop.id)?s:null;}
export type Category={id:string;name:string;nameTh:string|null;slug:string};
export type Variant={id:string;name:string;sku:string|null;price:number;stock:number};
export type VariantInput={id:string|null;name:string;sku:string;priceBaht:string;stock:string};
export type Product={id:string;shopId:string;name:string;description:string;categoryId:string;categorySlug:string;status:string;currency:"THB";price:number;originalPrice:number|null;revision?:string;hasVariants?:boolean;variants?:Variant[];inventory:{quantity:number;reservedQuantity:number;available:number}};
const label=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&x.length<=4000;
function price(x:unknown):x is number{return typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=100000000&&Math.abs(x*100-Math.round(x*100))<0.00001;}
export function categoryList(x:unknown):Category[]|null{const a=dataOf(x);if(!Array.isArray(a)||a.length>300)return null;const rows:Category[]=[];for(const item of a){const d=obj(item);if(!d||!id(d.id)||!label(d.name)||!label(d.slug)||(d.nameTh!=null&&!label(d.nameTh))||rows.some(c=>c.id===d.id))return null;rows.push({id:d.id,name:d.name,nameTh:typeof d.nameTh==="string"?d.nameTh:null,slug:d.slug});}return rows;}
export function product(x:unknown):Product|null{
 const d=obj(x),i=obj(d?.inventory);if(!d||!i||!id(d.id)||!id(d.shopId)||!id(d.categoryId)||!label(d.name)||typeof d.description!=="string"||!label(d.categorySlug)||!label(d.status)||d.currency!=="THB"||!price(d.price)||(d.originalPrice!==null&&!price(d.originalPrice))||!integer(i.quantity,0,1e9)||!integer(i.reservedQuantity,0,i.quantity)||!integer(i.available,0,i.quantity)||i.available!==i.quantity-i.reservedQuantity)return null;
 let variants:Variant[]|undefined;
 if(Array.isArray(d.variants)&&d.variants.length<=50){
  const rows:Variant[]=[];let valid=true;
  for(const v of d.variants){const x=obj(v);if(!x||!id(x.id)||!label(x.name)||x.name.length>160||x.sku!==null&&(typeof x.sku!=="string"||x.sku.length>80)||!price(x.price)||!integer(x.stock,0,1000000)||rows.some(y=>y.id===x.id)){valid=false;break;}rows.push({id:x.id,name:x.name,sku:x.sku as string|null,price:x.price,stock:x.stock});}
  if(valid&&Boolean(rows.length)===d.hasVariants)variants=rows;
 }
 return {id:d.id,shopId:d.shopId,categoryId:d.categoryId,name:d.name,description:d.description,categorySlug:d.categorySlug,status:d.status,currency:"THB",price:d.price,originalPrice:d.originalPrice as number|null,...(typeof d.revision==="string"&&/^[a-f0-9]{64}$/.test(d.revision)?{revision:d.revision}:{}),...(typeof d.hasVariants==="boolean"?{hasVariants:d.hasVariants}:{}),...(variants!==undefined?{variants}:{}),inventory:{quantity:i.quantity,reservedQuantity:i.reservedQuantity,available:i.available}};
}
export function productList(x:unknown):Product[]|null{const a=dataOf(x);if(!Array.isArray(a)||a.length>200)return null;const rows:Product[]=[];for(const v of a){const p=product(v);if(!p||rows.some(r=>r.id===p.id))return null;rows.push(p);}return rows;}
/** Local review preflight mirrors the checks in 0038, not the final approval.
 * Category pages are capped at 300; an absent category in a complete list is
 * blocked, while a full page is inconclusive and the server must decide. */
export function reviewPreflight(item:Product,categories:Category[]){
 const knownCategory=categories.some(c=>c.id===item.categoryId);
 const checks=[
  {key:"status",ok:item.status==="draft"},
  {key:"name",ok:!!item.name.trim()},
  {key:"price",ok:integer(item.price,1,100000000)},
  {key:"original",ok:item.originalPrice===null||integer(item.originalPrice,item.price,100000000)},
  {key:"reserved",ok:item.inventory.reservedQuantity===0},
  {key:"category",ok:knownCategory||categories.length===300},
 ] as const;
 return {checks,ready:checks.every(c=>c.ok),categoryUnconfirmed:!knownCategory&&categories.length===300};
}
export function matchesSellerProduct(item:Product,query:string,categories:Category[]){
 const q=query.trim().toLocaleLowerCase();
 if(!q)return true;
 const category=categories.find(c=>c.id===item.categoryId);
 const searchable=[item.id,item.name,item.categorySlug,category?.name??"",category?.nameTh??"",
  ...(item.variants??[]).flatMap(variant=>[variant.name,variant.sku??""])].join(" ").toLocaleLowerCase();
 return q.split(/\s+/).every(word=>searchable.includes(word));
}
export function draftPayload(d:{categoryId:string;name:string;description:string;priceBaht:string;originalPriceBaht:string;totalQuantity:string}){
 const int=(v:string)=>/^\d+$/.test(v)?Number(v):NaN;const priceBaht=int(d.priceBaht),originalPriceBaht=d.originalPriceBaht===""?null:int(d.originalPriceBaht),totalQuantity=int(d.totalQuantity);
 if(!id(d.categoryId)||!d.name.trim()||d.name.trim().length>160||/[\u0000-\u001f\u007f]/.test(d.name)||d.description.length>4000||!integer(priceBaht,1,100000000)||originalPriceBaht!==null&&!integer(originalPriceBaht,priceBaht,100000000)||!integer(totalQuantity,0,1000000))return null;
 return {categoryId:d.categoryId,name:d.name.trim(),description:d.description,priceBaht,originalPriceBaht,totalQuantity};
}
export function variantPayload(rows:VariantInput[]){
 if(rows.length<1||rows.length>50)return null;
 const clean=rows.map(x=>({id:x.id,name:x.name.trim(),sku:x.sku.trim()||null,priceBaht:/^\d+$/.test(x.priceBaht)?Number(x.priceBaht):NaN,stock:/^\d+$/.test(x.stock)?Number(x.stock):NaN}));
 if(clean.some(x=>x.id!==null&&!id(x.id)||!x.name||x.name.length>160||/[\u0000-\u001f\u007f]/.test(x.name)||x.sku!==null&&(x.sku.length>80||/[\u0000-\u001f\u007f]/.test(x.sku))||!integer(x.priceBaht,1,100000000)||!integer(x.stock,0,1000000)))return null;
 const names=clean.map(x=>x.name.toLowerCase()),skus=clean.flatMap(x=>x.sku?[x.sku.toLowerCase()]:[]),ids=clean.flatMap(x=>x.id?[x.id]:[]);
 if(new Set(names).size!==names.length||new Set(skus).size!==skus.length||new Set(ids).size!==ids.length||clean.reduce((a,x)=>a+x.stock,0)>1000000)return null;
 return clean;
}
export async function primarySellerRequest(path:string,method:"GET"|"POST"|"PATCH"|"PUT"="GET",body?:Record<string,unknown>,signal?:AbortSignal,expectedShop?:string){
 if(!canonicalSeller())throw Error("unavailable");
 const r=await fetch(prefix+"/"+path,{method,credentials:"same-origin",cache:"no-store",redirect:"error",headers:{...(body?{"Content-Type":"application/json"}:{}),...(expectedShop?{"X-Velnox-Seller-Product-Shop":expectedShop}:{})},body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
 const payload=await r.json().catch(()=>null);return {ok:r.ok,status:r.status,payload,code:typeof payload?.error?.code==="string"?payload.error.code:""};
}
