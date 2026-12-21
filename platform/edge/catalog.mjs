const PATH="/api/v1/catalog/products";
const WEB_ORIGIN="https://velshop.pages.dev";
const MAX_PAGE=36;
const response=(body,status=200,headers={})=>new Response(JSON.stringify(body),{
  status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin",...headers},
});
const error=(status,code,headers)=>response({success:false,error:{code}},status,headers);

function parse(url){
  for(const key of ["q","category","limit"]){
    if(url.searchParams.getAll(key).length>1)return null;
  }
  const q=(url.searchParams.get("q")??"").trim();
  const category=url.searchParams.get("category")??"";
  const rawLimit=url.searchParams.get("limit")??String(MAX_PAGE);
  if(q.length>80||/[\u0000-\u001f\u007f]/u.test(q)||
    (category!==""&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category))||category.length>64||
    !/^[1-9]\d?$/.test(rawLimit)||Number(rawLimit)>MAX_PAGE)return null;
  return {q,category,limit:Number(rawLimit)};
}

export function createCatalogHandler(read) {
  return async function handle(request,env,url){
    if(url.pathname!==PATH)return null;
    const origin=request.headers.get("origin");
    if(origin&&origin!==WEB_ORIGIN)return error(403,"ORIGIN_NOT_ALLOWED");
    const cors=origin?{"Access-Control-Allow-Origin":WEB_ORIGIN}:{};
    if(request.method==="OPTIONS"&&origin&&request.headers.get("access-control-request-method")==="GET"){
      return new Response(null,{status:204,headers:{...cors,"Access-Control-Allow-Methods":"GET","Vary":"Origin","Cache-Control":"no-store"}});
    }
    if(request.method!=="GET")return error(405,"METHOD_NOT_ALLOWED",{...cors,Allow:"GET"});
    const params=parse(url);
    if(!params)return error(400,"INVALID_QUERY",cors);
    if(!env.CATALOG_DATABASE_URL)return error(503,"CATALOG_NOT_CONFIGURED",cors);
    try{
      const rows=await read(env.CATALOG_DATABASE_URL,params);
      if(!Array.isArray(rows)||rows.length>params.limit)throw Error("Invalid database response");
      const data=rows.map((item)=>{
        const priceSatang=Number(item.priceSatang);
        if(!Number.isSafeInteger(priceSatang)||priceSatang<0||typeof item.id!=="string"
          ||typeof item.title!=="string"||typeof item.category!=="string"
          ||typeof item.categorySlug!=="string"||typeof item.storeName!=="string")throw Error("Invalid catalog row");
        return {id:item.id,title:item.title,category:item.category,categorySlug:item.categorySlug,priceSatang,storeName:item.storeName,available:item.available===true};
      });
      return response({success:true,data},200,cors);
    }catch{return error(503,"CATALOG_UNAVAILABLE",cors);}
  };
}

export async function readFromNeon(connection,{q,category,limit}){
  const {neon}=await import("@neondatabase/serverless");
  const sql=neon(connection,{fetchOptions:{signal:AbortSignal.timeout(3500),redirect:"error"}});
  return sql.query(
    "SELECT id, title, category, category_slug AS \"categorySlug\", price_satang AS \"priceSatang\", store_name AS \"storeName\", available " +
    "FROM public.velnox_marketplace_public_catalog " +
    "WHERE ($1::text = '' OR strpos(lower(title),lower($1)) > 0) " +
    "AND ($2::text = '' OR category_slug = $2) ORDER BY published_order DESC,id LIMIT $3",
    [q,category,limit],
  );
}
