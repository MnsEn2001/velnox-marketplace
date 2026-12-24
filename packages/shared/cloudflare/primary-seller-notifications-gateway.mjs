const SITE="https://velseller.pages.dev",INTERNAL="https://velnox-identity.internal",U=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pathRe=/^\/api\/auth\/provisional-seller\/(notifications(?:\/(?:read|dismiss|read-all|dismiss-all))?)$/;
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Seller notifications unavailable."}},{status,headers:safe});
export const isPrimarySellerNotificationRequest=r=>pathRe.test(new URL(r.url).pathname);
export async function primarySellerNotificationGateway({request,env}){
 const u=new URL(request.url),path=pathRe.exec(u.pathname)?.[1];
 if(u.origin!==SITE||!path||u.search)return fail(404,"NOT_FOUND");
 const read=request.method==="GET"&&path==="notifications",write=request.method==="POST"&&path!=="notifications";
 if(!read&&!write||read&&request.body)return fail(405,"METHOD_NOT_ALLOWED");
 const origin=request.headers.get("Origin");
 if(request.headers.has("Authorization")||(origin&&origin!==SITE)||write&&origin!==SITE||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
 if(!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const cookie=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional_seller="));
 if(cookie.length!==1||!/^velnox_provisional_seller=[a-f0-9]{64}$/.test(cookie[0]))return fail(401,"UNAUTHORIZED");
 const shop=request.headers.get("X-Velnox-Seller-Notification-Shop");if(!U.test(shop??""))return fail(400,"VALIDATION_ERROR");
 const h=new Headers({Origin:SITE,Cookie:cookie[0],"X-Velnox-Primary-Seller-Notification-Gateway":"1","X-Velnox-Seller-Notification-Shop":shop});
 if(write){const type=request.headers.get("Content-Type")??"";if(!/^application\/json(?:;|$)/i.test(type)||!request.body||Number(request.headers.get("Content-Length"))>1024)return fail(400,"VALIDATION_ERROR");h.set("Content-Type",type);}
 try{
  const res=await env.VELNOX_API.fetch(new Request(INTERNAL+"/api/primary-seller/"+path,{method:request.method,headers:h,body:write?request.body:undefined,duplex:"half",redirect:"manual"}));
  const data=await res.json().catch(()=>null);
  if(!data||(res.ok?data.success!==true||data.data?.owner!==shop:res.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:res.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
