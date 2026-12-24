const SHOP="https://velshop.pages.dev", SELLER="https://velseller.pages.dev", INTERNAL="https://velnox-identity.internal";
const ID="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const idRe=new RegExp("^"+ID+"$");
const buyerPath=new RegExp("^/api/(auth|mobile-auth)/provisional/commerce/chat/(threads(?:/start|/"+ID+"/messages)?)$");
const sellerPath=new RegExp("^/api/auth/provisional-seller/chat/(threads(?:/"+ID+"/messages)?)$");
const safe={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Chat unavailable."}},{status,headers:safe});
export function isPrimaryChatRequest(request){const p=new URL(request.url).pathname;return buyerPath.test(p)||sellerPath.test(p);}
export async function primaryChatGateway({request,env}){
 const url=new URL(request.url),b=buyerPath.exec(url.pathname),s=sellerPath.exec(url.pathname);
 const surface=b&&url.origin===SHOP?(b[1]==="auth"?"web":"mobile"):s&&url.origin===SELLER?"seller-web":null;
 if(!surface)return fail(404,"NOT_FOUND");
 const path=b?b[2]:s[1],method=request.method;
 const read=method==="GET"&&path!=="threads/start";
 const write=method==="POST"&&path!=="threads";
 if(!read&&!write||read&&request.body)return fail(405,"METHOD_NOT_ALLOWED");
 const params=[...url.searchParams.entries()];
 if(params.length>1||params.length===1&&(!read||params[0][0]!=="cursor"||!idRe.test(params[0][1])))return fail(400,"VALIDATION_ERROR");
 if(env.PRIMARY_CHAT_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const h=new Headers({"X-Velnox-Primary-Chat-Gateway":"1"});
 if(surface==="mobile"){
  if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
  const auth=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return fail(401,"UNAUTHORIZED");h.set("Authorization",auth);
 }else{
  const origin=surface==="web"?SHOP:SELLER,name=surface==="web"?"velnox_provisional":"velnox_provisional_seller",supplied=request.headers.get("Origin");
  if(request.headers.has("Authorization")||(supplied&&supplied!==origin)||write&&supplied!==origin||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  const cookies=(request.headers.get("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(name+"="));
  if(cookies.length!==1||!new RegExp("^"+name+"=[a-f0-9]{64}$").test(cookies[0]))return fail(401,"UNAUTHORIZED");
  h.set("Origin",origin);h.set("Cookie",cookies[0]);
 }
 const expected=request.headers.get("X-Velnox-Chat-Owner");if(!idRe.test(expected??""))return fail(400,"VALIDATION_ERROR");h.set("X-Velnox-Chat-Owner",expected);
 if(write){
  const type=request.headers.get("Content-Type")??"";
  if(!request.body||!/^application\/json(?:\s*;|$)/i.test(type)||Number(request.headers.get("Content-Length"))>20000)return fail(400,"VALIDATION_ERROR");
  h.set("Content-Type",type);
 }
 try{
  const dest=INTERNAL+"/api/primary-chat/"+surface+"/"+path+(params.length?"?cursor="+params[0][1]:"");
  const r=await env.VELNOX_API.fetch(new Request(dest,{method,headers:h,body:write?request.body:undefined,duplex:"half",redirect:"manual"}));
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true:r.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
