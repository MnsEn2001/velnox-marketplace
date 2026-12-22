import {identityGateway,matchPrivate} from "./identity-gateway.mjs";
import {makeLegacy,matchLegacy} from "./legacy-catalog.mjs";
import {createCatalogHandler,readFromNeon} from "./catalog.mjs";

const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{
  status, headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers},
});

function readinessTarget(value){
  if(typeof value!=="string"||!value.trim())return null;
  try{
    const url=new URL(value);
    if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash)return null;
    return new URL("/health/ready",url);
  }catch{return null;}
}

export function makeWorker(call=globalThis.fetch,readCatalog=readFromNeon,readCategories){
  const legacy=makeLegacy();
  const catalog=createCatalogHandler(readCatalog,readCategories);
  return {
    async fetch(request,env={}){
      const url=new URL(request.url);
      const path=url.pathname;
      if(matchLegacy(path))return legacy(request,env,url);
      if(path==="/api/v1/catalog/products"||path==="/api/v1/catalog/categories")return catalog(request,env,url);
      if(matchPrivate(path))return identityGateway(request,env,url);
      if(path!=="/health/live"&&path!=="/health/ready")return json({error:"not_found"},404);
      if(request.method!=="GET")return json({error:"method_not_allowed"},405,{Allow:"GET"});
      if(path==="/health/live")return json({ok:true,service:"velnox-api",layer:"edge"});
      const target=readinessTarget(env.NEST_ORIGIN);
      if(!target)return json({ok:false,service:"velnox-api",origin:"not_configured"},503);
      try{
        const response=await call(target,{method:"GET",redirect:"error",signal:AbortSignal.timeout(3500),
          headers:env.NEST_HEALTH_TOKEN?{Authorization:"Bearer "+env.NEST_HEALTH_TOKEN}:{}});
        if(response.body){try{await response.body.cancel();}catch{}}
        if(response.ok)return json({ok:true,service:"velnox-api",origin:"process_ready"});
      }catch{}
      return json({ok:false,service:"velnox-api",origin:"unavailable"},503);
    },
  };
}

export default makeWorker();
