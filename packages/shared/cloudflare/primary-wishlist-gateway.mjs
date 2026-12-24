const SHOP="https://velshop.pages.dev",INTERNAL="https://velnox-identity.internal";
const ID="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const idRe=new RegExp("^"+ID+"$");
const pathRe=new RegExp("^/api/(auth|mobile-auth)/provisional/commerce/wishlist/(items(?:/"+ID+"|/state)?)$");
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const reject=(status,code)=>Response.json({success:false,error:{code,message:"Wishlist unavailable."}},{status,headers:safe});
export function isPrimaryWishlistRequest(request){return pathRe.test(new URL(request.url).pathname)}
export async function primaryWishlistGateway({request,env}){
 const url=new URL(request.url),match=pathRe.exec(url.pathname);
 if(url.origin!==SHOP||!match)return reject(404,"NOT_FOUND");
 const surface=match[1]==="auth"?"web":"mobile",path=match[2],method=request.method;
 const list=method==="GET"&&path==="items",read=method==="GET"&&path!=="items"&&path!=="items/state",write=method==="POST"&&path==="items/state";
 if(!list&&!read&&!write||method==="GET"&&request.body)return reject(405,"METHOD_NOT_ALLOWED");
 const params=[...url.searchParams.entries()];
 if(params.length>1||params.length===1&&(!list||params[0][0]!=="cursor"||!idRe.test(params[0][1])))return reject(400,"VALIDATION_ERROR");
 if((env.PRIMARY_WISHLIST_ENABLED!=="1"&&(write||env.PRIMARY_WISHLIST_READ_ONLY_ENABLED!=="1"))||!env.VELNOX_API)return reject(503,"MARKETPLACE_NOT_READY");
 const h=new Headers({"X-Velnox-Primary-Wishlist-Gateway":"1"});
 if(surface==="mobile"){
  if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return reject(403,"FORBIDDEN");
  const auth=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return reject(401,"UNAUTHORIZED");h.set("Authorization",auth);
 }else{
  const origin=request.headers.get("Origin");
  if(request.headers.has("Authorization")||(origin&&origin!==SHOP)||write&&origin!==SHOP||request.headers.get("Sec-Fetch-Site")==="cross-site")return reject(403,"FORBIDDEN");
  const cookies=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional="));
  if(cookies.length!==1||!/^velnox_provisional=[a-f0-9]{64}$/.test(cookies[0]))return reject(401,"UNAUTHORIZED");
  h.set("Origin",SHOP);h.set("Cookie",cookies[0]);
 }
 const expected=request.headers.get("X-Velnox-Wishlist-Owner");
 if(!idRe.test(expected??""))return reject(400,"VALIDATION_ERROR");
 h.set("X-Velnox-Wishlist-Owner",expected);
 if(write){
  const type=request.headers.get("Content-Type")??"";
  if(!request.body||!/^application\/json(?:\s*;|$)/i.test(type)||Number(request.headers.get("Content-Length"))>2048)return reject(400,"VALIDATION_ERROR");
  h.set("Content-Type",type);
 }
 try{
  const dest=INTERNAL+"/api/primary-wishlist/"+surface+"/"+path+(params.length?"?cursor="+params[0][1]:"");
  const r=await env.VELNOX_API.fetch(new Request(dest,{method,headers:h,body:write?request.body:undefined,duplex:"half",redirect:"manual"}));
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true:r.status<400||typeof data.error?.code!=="string"))return reject(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers:safe});
 }catch{return reject(503,"MARKETPLACE_NOT_READY")}
}
