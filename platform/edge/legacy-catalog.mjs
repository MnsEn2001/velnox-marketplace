const ORIGIN="https://velshop.pages.dev";
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const paths=new Set(["/api/products/catalog","/api/categories","/api/categories/tree","/api/categories/stats","/api/shops"]);
// Legacy aggregate columns are not evidence of persisted, verified purchases.
const sorts={newest:"created_at DESC,id",price_asc:"price_satang ASC,id",price_desc:"price_satang DESC,id"};
const disabledReviewSorts=new Set(["popular","rating"]);
export function matchLegacy(path){return paths.has(path)||(/^\/api\/(?:products|shops)\/[^/]+$/.test(path)&&ID.test(path.split("/").at(-1)));}
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff",...headers}});
const err=(code,status,headers)=>json({success:false,error:{code}},status,headers);
const ok=(data,headers)=>json({success:true,data},200,headers);
function int(value,fallback,max){if(value===null)return fallback;if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max)throw Error("invalid");return Number(value);}
function money(value,fallback,max){if(value===null)return fallback;if(!/^\d{1,10}(\.\d{1,2})?$/.test(value))throw Error("invalid");const n=Math.round(Number(value)*100);if(n>max)throw Error("invalid");return n;}
export function parseLegacy(params){
 const q=(params.get("q")||"").trim(),category=params.get("category")||"",shop=params.get("shopId")||"";
 const requestedSort=params.get("sortBy")||"newest",sort=disabledReviewSorts.has(requestedSort)?"newest":requestedSort;
 if([...new Set(params.keys())].some(key=>params.getAll(key).length!==1))throw Error("invalid");
 if(q.length>80||/[\x00-\x1f]/.test(q)||category.length>64||(category&&!/^[a-z0-9-]+$/.test(category))||(shop&&!ID.test(shop))||!Object.hasOwn(sorts,sort))throw Error("invalid");
 for(const key of ["inStock","onSale"])if(params.has(key)&&!["true","false","1","0"].includes(params.get(key)))throw Error("invalid");
 const limit=int(params.get("limit"),24,100),offset=int(params.get("offset"),0,10000);
 const min=money(params.get("minPrice"),0,9007199254740991),max=money(params.get("maxPrice"),9007199254740991,9007199254740991);
 const rating=money(params.get("minRating"),0,500)/100;
 if(!limit||min>max)throw Error("invalid");
 if(rating>0)throw new Error("reviews-unavailable");
 return {q,category:category==="all"?"":category,shop,sort,requestedSort,limit,offset,min,max,inStock:["true","1"].includes(params.get("inStock")),onSale:["true","1"].includes(params.get("onSale"))};
}
export function product(row,variants,mediaEnabled=false){
 const n=Number(row.price_satang); if(!Number.isSafeInteger(n)||n<0)throw Error("bad price");
 const stock=Number(row.stock);if(!Number.isSafeInteger(stock)||stock<0)throw Error("bad stock");
 const ids=mediaEnabled&&Array.isArray(row.image_media_ids)&&row.image_media_ids.length<=8&&row.image_media_ids.every(x=>typeof x==="string"&&ID.test(x)&&x===x.toLowerCase())&&new Set(row.image_media_ids).size===row.image_media_ids.length?row.image_media_ids:[];
 const images=ids.map((id,index)=>{const url=ORIGIN+"/api/product-media/"+id;return {id,productId:row.id,url,displayUrl:url,thumbUrl:url,storageProvider:"cloudflare-r2",storageKey:null,alt:String(row.title??"").slice(0,160),sortOrder:index,isPrimary:index===0,width:null,height:null,createdAt:null};});
 const out={id:row.id,name:row.title,shopId:row.shop_id,sellerId:row.seller_id,shopName:row.store_name,shopSlug:row.shop_slug,
 category:row.category_slug,categorySlug:row.category_slug,description:row.description,price:n/100,
 compareAtPrice:row.original_price===null?null:Number(row.original_price)/100,currency:"THB",unit:"ชิ้น",status:"published",
 rejectionReason:null,supplier:null,createdAt:new Date(row.created_at).getTime(),updatedAt:new Date(row.updated_at).getTime(),
 images,primaryImage:images[0]??null,rating:null,reviewCount:null,reviewsAvailable:false,
 inventory:{productId:row.id,shopId:row.shop_id,quantity:stock,available:stock}};
 if(variants)out.variants=variants.map(v=>({id:v.id,productId:v.product_id,name:v.name,price:Number(v.price_satang)/100,stock:Number(v.stock),sku:null,status:"active",sortOrder:0}));
 return out;
}
// Storefront metadata is derived exclusively from the published-product view.
 // Unavailable profile/aggregate fields stay null instead of inventing data.
export function publicShop(rows,mediaEnabled=false){
 if(!rows.length)return null;
 const first=rows[0],total=Number(first.product_count);
 if(!Number.isSafeInteger(total)||total<rows.length||
    rows.some(row=>row.shop_id!==first.shop_id||row.seller_id!==first.seller_id))throw Error("bad shop");
 return {shop:{id:first.shop_id,sellerId:first.seller_id,name:first.store_name,slug:first.shop_slug,
  description:null,logo:null,cover:null,imageUrl:null,announcement:null,status:"active",currency:"THB",
  createdAt:null,productCount:total,orderCount:null,rating:null,reviewCount:null},
  products:rows.map(row=>product(row,undefined,mediaEnabled)),total};
}
export function tree(rows){
 const map=new Map(rows.map(r=>[r.slug,{id:r.slug,slug:r.slug,name:r.name,display_name:r.name,parentId:r.parent_slug,level:r.level,productCount:Number(r.product_count),children:[]}]));
 const roots=[];for(const node of map.values()){if(node.parentId&&map.has(node.parentId))map.get(node.parentId).children.push(node);else roots.push(node);}return roots;
}
export async function readLegacy(connection,kind,params,mediaEnabled=false){
 const {default:postgres}=await import("postgres");const sql=postgres(connection,{max:1,connect_timeout:6,fetch_types:false});
 try{
 if(kind==="categories")return tree(await sql`SELECT c.*, (SELECT count(*)::int FROM public.velnox_original_storefront_products p WHERE p.category_slug=c.slug) AS product_count FROM public.velnox_marketplace_public_categories c ORDER BY c.level,c.sort_order,c.slug LIMIT 256`);
 if(kind==="shops")return await sql`SELECT shop_id AS id,store_name AS name,count(*)::int AS "productCount" FROM public.velnox_original_storefront_products GROUP BY shop_id,store_name ORDER BY store_name,shop_id LIMIT 256`;
 if(kind==="shop-detail"){
   const rows=await sql`SELECT p.*,count(*) OVER() AS product_count FROM public.velnox_original_storefront_products p WHERE p.shop_id=${params.id} ORDER BY p.created_at DESC,p.id LIMIT 100`;
   return publicShop(rows,mediaEnabled);
 }
 if(kind==="detail"){const rows=await sql`SELECT * FROM public.velnox_original_storefront_products WHERE id=${params.id}`;if(!rows.length)return null;const vs=await sql`SELECT * FROM public.velnox_original_storefront_variants WHERE product_id=${params.id} ORDER BY id LIMIT 100`;return product(rows[0],vs,mediaEnabled);}
 const a=params;
 const filter=sql`FROM public.velnox_original_storefront_products p WHERE (${a.q}='' OR strpos(lower(title),lower(${a.q}))>0) AND (${a.category}='' OR category_slug IN(SELECT slug FROM public.velnox_marketplace_public_categories WHERE slug=${a.category} OR parent_slug=${a.category} OR root_slug=${a.category})) AND (${a.shop}='' OR shop_id=${a.shop}) AND price_satang BETWEEN ${a.min} AND ${a.max} AND (NOT ${a.inStock}::boolean OR stock>0) AND (NOT ${a.onSale}::boolean OR original_price>price_satang)`;
 const total=(await sql`SELECT count(*)::int AS total ${filter}`)[0].total;
 const rows=await sql`SELECT p.* ${filter} ORDER BY ${sql.unsafe(sorts[a.sort])} LIMIT ${a.limit} OFFSET ${a.offset}`;
 return {items:rows.map(row=>product(row,undefined,mediaEnabled)),total,sortApplied:a.sort,requestedSort:a.requestedSort,reviewsAvailable:false};
 }finally{await sql.end({timeout:0});}
}
export function makeLegacy(read=readLegacy){return async(request,env,url)=>{
 const origin=request.headers.get("Origin");if(origin&&origin!==ORIGIN)return err("ORIGIN_NOT_ALLOWED",403);
 const cors=origin?{"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Credentials":"true"}:{};
 if(request.method==="OPTIONS"&&origin&&request.headers.get("Access-Control-Request-Method")==="GET")return new Response(null,{status:204,headers:{...cors,"Access-Control-Allow-Methods":"GET","Access-Control-Allow-Headers":"Authorization, Content-Type","Vary":"Origin"}});
 if(request.method!=="GET")return err("METHOD_NOT_ALLOWED",405,cors);
 let kind,params;try{if(url.pathname==="/api/products/catalog"){kind="list";params=parseLegacy(url.searchParams);}else if(url.pathname.startsWith("/api/categories"))kind="categories";else if(url.pathname==="/api/shops")kind="shops";else if(url.pathname.startsWith("/api/shops/")){kind="shop-detail";params={id:url.pathname.split("/").at(-1)};}else{kind="detail";params={id:url.pathname.split("/").at(-1)};}}catch(e){return e?.message==="reviews-unavailable"?err("REVIEWS_UNAVAILABLE",422,cors):err("INVALID_QUERY",400,cors);}
 const dsn=env.CATALOG_DB?.connectionString;if(!dsn)return err("CATALOG_NOT_CONFIGURED",503,cors);
 try{const data=await read(dsn,kind,params,env.PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED==="1");return data===null?err("NOT_FOUND",404,cors):ok(data,cors);}catch{return err("CATALOG_UNAVAILABLE",503,cors);}
};}
