const site="https://velseller.pages.dev",inside="https://velnox-identity.internal";
const ID="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const route=new RegExp("^/api/auth/provisional-seller/fulfillment/shops/("+ID+")/(origin|products/("+ID+")/parcel)$");
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Shipping profile unavailable."}},{status,headers});
export function isPrimarySellerFulfillmentRequest(request){return route.test(new URL(request.url).pathname)}
export async function primarySellerFulfillmentGateway({request,env}){
 const url=new URL(request.url),m=route.exec(url.pathname),method=request.method,origin=request.headers.get("Origin");
 if(url.origin!==site||url.search||!m)return fail(404,"NOT_FOUND");
 const read=method==="GET",write=method==="PUT";
 if(!read&&!write||read&&request.body)return fail(405,"METHOD_NOT_ALLOWED");
 if(request.headers.has("Authorization")||(origin&&origin!==site)||write&&origin!==site||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
 if((env.PRIMARY_SELLER_FULFILLMENT_ENABLED!=="1"&&(write||env.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_ENABLED!=="1"))||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const cookies=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional_seller="));
 if(cookies.length!==1||!/^velnox_provisional_seller=[a-f0-9]{64}$/.test(cookies[0]))return fail(401,"UNAUTHORIZED");
 const h=new Headers({"X-Velnox-Primary-Seller-Fulfillment-Gateway":"1","Origin":site,"Cookie":cookies[0]});
 if(write){const type=request.headers.get("Content-Type")??"";if(!request.body||!/^application\/json(?:\s*;|$)/i.test(type)||Number(request.headers.get("Content-Length"))>4096)return fail(400,"VALIDATION_ERROR");h.set("Content-Type",type)}
 try{
  const r=await env.VELNOX_API.fetch(new Request(inside+"/api/primary-seller-fulfillment/shops/"+m[1]+"/"+m[2],{method,headers:h,body:write?request.body:undefined,duplex:"half",redirect:"manual"}));
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true:r.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers});
 }catch{return fail(503,"MARKETPLACE_NOT_READY")}
}
