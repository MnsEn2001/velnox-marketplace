const U="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",uuid=new RegExp("^"+U+"$");
const buyer="https://velshop.pages.dev",seller="https://velseller.pages.dev";
const bp=new RegExp("^/api/(auth|mobile-auth)/provisional/commerce/order-support/("+U+")$"),sp=new RegExp("^/api/auth/provisional-seller/order-support/("+U+")$");
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Order support request unavailable."}},{status,headers:safe});
export const isPrimaryOrderSupportRequest=request=>bp.test(new URL(request.url).pathname)||sp.test(new URL(request.url).pathname);
export async function primaryOrderSupportGateway({request,env}){
 const u=new URL(request.url),b=bp.exec(u.pathname),s=sp.exec(u.pathname),surface=b&&u.origin===buyer?(b[1]==="auth"?"web":"mobile"):s&&u.origin===seller?"seller-web":null;
 if(!surface||u.search)return fail(404,"NOT_FOUND");
 const write=request.method==="POST";if(!write&&request.method!=="GET"||!write&&request.body)return fail(405,"METHOD_NOT_ALLOWED");
 if(env.PRIMARY_ORDER_READ_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const h=new Headers({"X-Velnox-Primary-Support-Gateway":"1"});
 if(surface==="mobile"){
  if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
  const auth=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return fail(401,"UNAUTHORIZED");h.set("Authorization",auth);
 }else{
  const origin=surface==="seller-web"?seller:buyer,cookie=surface==="seller-web"?"velnox_provisional_seller":"velnox_provisional";
  const supplied=request.headers.get("Origin");
  if(request.headers.has("Authorization")||(supplied&&supplied!==origin)||write&&supplied!==origin||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  const c=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookie+"="));
  if(c.length!==1||!new RegExp("^"+cookie+"=[a-f0-9]{64}$").test(c[0]))return fail(401,"UNAUTHORIZED");
  h.set("Origin",origin);h.set("Cookie",c[0]);
 }
 const owner=request.headers.get("X-Velnox-Support-Owner");if(!uuid.test(owner??""))return fail(400,"VALIDATION_ERROR");
 h.set("X-Velnox-Support-Owner",owner);
 if(write){const type=request.headers.get("Content-Type")??"";if(!/^application\/json(?:;|$)/i.test(type)||!request.body||Number(request.headers.get("Content-Length"))>512)return fail(400,"VALIDATION_ERROR");h.set("Content-Type",type);}
 const id=b?b[2]:s[1];
 try{
  const r=await env.VELNOX_API.fetch(new Request("https://velnox-identity.internal/api/primary-order-support/"+surface+"/order-support/"+id,{method:request.method,headers:h,body:write?request.body:undefined,redirect:"manual",duplex:"half"}));
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true||data.data?.owner!==owner||data.data?.orderId!==id||data.data?.requestOnly!==true:r.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
