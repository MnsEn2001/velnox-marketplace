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
    const hyperdrive=env.CATALOG_DB?.connectionString;
    if(!hyperdrive&&!env.CATALOG_DATABASE_URL)return error(503,"CATALOG_NOT_CONFIGURED",cors);
    try{
      const rows=hyperdrive ? await readFromHyperdrive(hyperdrive,params)
        : await read(env.CATALOG_DATABASE_URL,params);
      if(!Array.isArray(rows)||rows.length>params.limit)throw Error("Invalid database response");
      const data=rows.map((item)=>{
        const priceSatang=Number(item.priceSatang);
        if(!Number.isSafeInteger(priceSatang)||priceSatang<0||typeof item.id!=="string"
          ||typeof item.title!=="string"||typeof item.category!=="string"
          ||typeof item.categorySlug!=="string"||typeof item.storeName!=="string")throw Error("Invalid catalog row");
        return {id:item.id,title:item.title,category:item.category,categorySlug:item.categorySlug,priceSatang,storeName:item.storeName,available:item.available===true};
      });
      return response({success:true,data},200,cors);
    }catch(err){
      const source=err?.sourceError?.name;
      const code=typeof err?.code==="string"&&/^[A-Z0-9]{5}$/.test(err.code)?err.code:null;
      const name=typeof err?.name==="string"&&["TypeError","ReferenceError","Error","NeonDbError","TimeoutError","AbortError"].includes(err.name)?err.name:null;
      const kind=source==="TimeoutError"||source==="AbortError"?"timeout":source==="TypeError"?"network":typeof err?.code==="string"?"database":"unexpected";
      const msg=String(err?.message??"");
      const diagnostic=/illegal invocation/i.test(msg)?"invocation":/not defined/i.test(msg)?"missing_global":/password authentication/i.test(msg)?"auth":/fetch failed/i.test(msg)?"fetch":null;
      console.warn(JSON.stringify({event:"velnox_public_catalog_unavailable",kind,code,name,diagnostic}));
      return error(503,"CATALOG_UNAVAILABLE",cors);
    }
  };
}

export async function readFromNeon(connection,{q,category,limit}){
  const {neon,neonConfig}=await import("@neondatabase/serverless");
  neonConfig.fetchFunction=(url,options)=>globalThis.fetch(url,options);
  const sql=neon(connection,{fetchOptions:{signal:AbortSignal.timeout(8000),redirect:"error"}});
  return sql.query(
    "SELECT id, title, category, category_slug AS \"categorySlug\", price_satang AS \"priceSatang\", store_name AS \"storeName\", available " +
    "FROM public.velnox_marketplace_public_catalog " +
    "WHERE ($1::text = '' OR strpos(lower(title),lower($1)) > 0) " +
    "AND ($2::text = '' OR category_slug = $2) ORDER BY published_order DESC,id LIMIT $3",
    [q,category,limit],
  );
}

export async function readFromHyperdrive(connection,{q,category,limit}){
  const {default:postgres}=await import("postgres");
  const sql=postgres(connection,{max:1,connect_timeout:6,fetch_types:false});
  try{
    return await sql`
      SELECT id, title, category, category_slug AS "categorySlug", price_satang AS "priceSatang", store_name AS "storeName", available
      FROM public.velnox_marketplace_public_catalog
      WHERE (${q}::text = '' OR strpos(lower(title),lower(${q})) > 0)
        AND (${category}::text = '' OR category_slug = ${category})
      ORDER BY published_order DESC,id LIMIT ${limit}
    `;
  } finally { await sql.end({timeout:0}); }
}
