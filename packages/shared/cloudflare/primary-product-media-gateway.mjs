const seller="https://velseller.pages.dev",shop="https://velshop.pages.dev",inside="https://velnox-identity.internal";
const U="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",sellerPath=new RegExp("^/api/auth/provisional-seller/products/("+U+")/media(?:/("+U+")(?:/(primary))?)?$"),publicPath=new RegExp("^/api/product-media/("+U+")$");
const imageTypes=new Set(["image/png","image/jpeg","image/webp"]),max=5242880;
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Product image unavailable."}},{status,headers:safe});
export function isPrimaryProductMediaSellerRequest(request){return sellerPath.test(new URL(request.url).pathname);}
export async function primaryProductMediaGateway({request,env}){
 const u=new URL(request.url),s=sellerPath.exec(u.pathname),p=publicPath.exec(u.pathname);
 if(u.search||!((s&&u.origin===seller)||(p&&u.origin===shop)))return fail(404,"NOT_FOUND");
 const h=new Headers({"X-Velnox-Primary-Product-Media-Gateway":"1"});
 let path,upload=false,binary=false;
 if(p){
   if(request.method!=="GET"||request.body)return fail(405,"METHOD_NOT_ALLOWED");
   if(request.headers.has("Authorization")||(request.headers.has("Origin")&&request.headers.get("Origin")!==shop))return fail(403,"FORBIDDEN");
   if(env.PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
   path="public/"+p[1];binary=true;
 }else{
   const [,product,asset,operation]=s,method=request.method,origin=request.headers.get("Origin");
   upload=method==="POST"&&!asset&&!operation;
   const read=method==="GET"&&!operation,remove=method==="DELETE"&&!!asset&&!operation,primary=method==="POST"&&!!asset&&operation==="primary";
   if(!upload&&!read&&!remove&&!primary)return fail(405,"METHOD_NOT_ALLOWED");
   if(request.headers.has("Authorization")||(origin&&origin!==seller)||(!read&&origin!==seller)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   if(env.PRIMARY_PRODUCT_MEDIA_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
   const cookies=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional_seller="));
   if(cookies.length!==1||!/^velnox_provisional_seller=[a-f0-9]{64}$/.test(cookies[0]))return fail(401,"UNAUTHORIZED");
   const expectedShop=request.headers.get("X-Velnox-Media-Shop");
   if(!expectedShop||!new RegExp("^"+U+"$").test(expectedShop))return fail(400,"VALIDATION_ERROR");
   h.set("X-Velnox-Media-Shop",expectedShop);h.set("Cookie",cookies[0]);h.set("Origin",seller);
   if(!upload&&request.body)return fail(400,"VALIDATION_ERROR");
   if(upload){
    const type=request.headers.get("Content-Type"),length=request.headers.get("Content-Length");
    if(!imageTypes.has(type)||!request.body)return fail(415,"VALIDATION_ERROR");
    if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))return fail(413,"PAYLOAD_TOO_LARGE");
    h.set("Content-Type",type);
    if(length!==null)h.set("Content-Length",length);
   }
   binary=read&&!!asset;
   path="seller/"+product+(asset?"/"+asset:"")+(operation?"/"+operation:"");
 }
 try{
  const r=await env.VELNOX_API.fetch(new Request(inside+"/api/primary-product-media/"+path,{method:request.method,headers:h,body:upload?request.body:undefined,duplex:"half",redirect:"manual"}));
  if(binary&&r.ok){
   const type=r.headers.get("Content-Type"),length=r.headers.get("Content-Length");
   if(r.status!==200||!imageTypes.has(type)||!/^[0-9]{1,7}$/.test(length??"")||Number(length)<1||Number(length)>max||!r.body)return fail(503,"MARKETPLACE_NOT_READY");
   return new Response(r.body,{headers:{...safe,"Content-Type":type,"Content-Length":length,"Cross-Origin-Resource-Policy":"same-origin"}});
  }
  if(r.status>=300&&r.status<400)return fail(503,"MARKETPLACE_NOT_READY");
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true:r.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
