const site="https://velshop.pages.dev",inside="https://velnox-identity.internal";
const images=new Set(["image/png","image/jpeg","image/webp"]);
const maxImage=5242880;
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Marketplace request unavailable."}},{status,headers:safe});
export async function primaryBuyerGateway({request,env}){
 const url=new URL(request.url),m=/^\/api\/(auth|mobile-auth)\/provisional\/commerce\/(shipping\/(?:quote|review|test-review)|cart(?:\/(?:add|remove|item\/[a-f0-9-]{36}))?|addresses(?:\/(?:create|[a-f0-9-]{36}))?|notifications(?:\/(?:read|dismiss|read-all|dismiss-all))?|profile|upload\/(?:avatar|cover)|media\/[a-f0-9-]{36})$/.exec(url.pathname);
 if(url.origin!==site||url.search||!m)return fail(404,"NOT_FOUND");
 const surface=m[1]==="auth"?"web":"mobile",path=m[2],method=request.method;
 const read=method==="GET",write=method==="POST"||method==="PUT";
 const delivery=path==="shipping/quote"||path==="shipping/review"||path==="shipping/test-review";
 const notification=path==="notifications"||path.startsWith("notifications/");
 const imageRead=path.startsWith("media/"),imageWrite=path.startsWith("upload/");
 const allowed=notification?(path==="notifications"?read:method==="POST"):imageRead?read:imageWrite?method==="POST":path==="profile"?read||method==="PUT":path==="cart"||path==="addresses"?read:delivery||path==="cart/add"||path==="cart/remove"||path==="addresses/create"?method==="POST":path.startsWith("cart/item/")?method==="DELETE"||method==="PUT":method==="DELETE";
 if(!allowed)return fail(405,"METHOD_NOT_ALLOWED");
 if(!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const h=new Headers({"X-Velnox-Primary-Buyer-Gateway":"1"});
 if(surface==="web"){
   const origin=request.headers.get("Origin");
   if(request.headers.has("Authorization")||(origin&&origin!==site)||(!read&&origin!==site)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   const cookies=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional="));
   if(cookies.length!==1||!/^velnox_provisional=[a-f0-9]{64}$/.test(cookies[0]))return fail(401,"UNAUTHORIZED");
   h.set("Cookie",cookies[0]);h.set("Origin",site);
 }else{
   if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   const token=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(token??""))return fail(401,"UNAUTHORIZED");h.set("Authorization",token);
 }
 // Profile JSON and upload are bound to the owner rendered by the client. Existing
 // signed mobile releases and asset-specific <img> reads remain compatible.
 if(path==="profile"||imageWrite||imageRead){
   const expected=request.headers.get("X-Velnox-Profile-Owner");
   if((surface==="web"&&!imageRead||expected!==null)&&! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(expected??""))return fail(400,"VALIDATION_ERROR");
   if(expected!==null)h.set("X-Velnox-Profile-Owner",expected);
 }
 if(notification||delivery||path==="cart"||path.startsWith("cart/")||path==="addresses"||path.startsWith("addresses/")){
   const expected=request.headers.get("X-Velnox-Commerce-Owner");
   if((notification||surface==="web"||expected!==null)&&! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(expected??""))return fail(400,"VALIDATION_ERROR");
   if(expected!==null)h.set("X-Velnox-Commerce-Owner",expected);
 }
 if(write){
   const type=request.headers.get("Content-Type")??"";
   if(!(imageWrite?images.has(type):/^application\/json(?:;|$)/i.test(type))||!request.body||Number(request.headers.get("Content-Length"))>(imageWrite?maxImage:16384))return fail(400,"VALIDATION_ERROR");
   h.set("Content-Type",type);
 }
 try{
  const res=await env.VELNOX_API.fetch(new Request(inside+(delivery?"/api/primary-delivery/":"/api/primary-buyer/")+surface+"/"+path,{method,headers:h,body:write?request.body:undefined,duplex:"half",redirect:"manual"}));
  if(imageRead&&res.ok){
    const type=res.headers.get("Content-Type"),length=res.headers.get("Content-Length");
    if(!images.has(type)||!/^[0-9]{1,7}$/.test(length??"")||Number(length)<1||Number(length)>maxImage||!res.body)return fail(503,"MARKETPLACE_UNAVAILABLE");
    return new Response(res.body,{headers:{...safe,"Content-Type":type,"Content-Length":length,"Cross-Origin-Resource-Policy":"same-origin"}});
  }
  const data=await res.json().catch(()=>null);
  if(!data||(res.ok?data.success!==true:res.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_UNAVAILABLE");
  if((notification||delivery)&&res.ok&&h.has("X-Velnox-Commerce-Owner")&&data.data?.owner!==h.get("X-Velnox-Commerce-Owner"))return fail(503,"MARKETPLACE_UNAVAILABLE");
  return Response.json(data,{status:res.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_UNAVAILABLE");}
}
