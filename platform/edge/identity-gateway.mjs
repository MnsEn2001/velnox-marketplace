// Explicit boundary between the public catalog and the separately deployed identity service.
// No request body, credentials, or headers are logged, and no public route may select its upstream.
const ORIGINS=new Set(["https://velshop.pages.dev","https://velseller.pages.dev","https://velcenter.pages.dev"]);
const METHODS=new Map([
 ["password-login","POST"],["login","POST"],["email/start","POST"],["email/complete","POST"],
 ["refresh","POST"],["logout","POST"],["me","GET"],
]);
const PRIVATE=/^\/api\/(?:v1\/)?(?:auth|seller|admin|customer|cart|orders|payments|stripe|media|upload|realtime|chat)(?:\/|$)/;
const AUTH=/^\/api\/(?:v1\/)?auth\/(.+)$/;
const ALLOWED_HEADERS=new Set(["content-type","authorization","x-requested-with","idempotency-key"]);
const unavailable="ระบบบัญชีและบริการส่วนตัวกำลังเตรียมความพร้อม กรุณาลองใหม่ภายหลัง";
const fail=(code,message,status,headers)=>json({success:false,error:{code,message}},status,headers);
const json=(data,status,headers)=>new Response(JSON.stringify(data),{status,headers:{
 "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers,
}});
export const matchPrivate=path=>PRIVATE.test(path);
export function identityGateway(request,env,url){
 return execute(request,env,url);
}
async function execute(request,env,url){
 const origin=request.headers.get("Origin");
 const cors=origin&&ORIGINS.has(origin)?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true","Vary":"Origin"}:{"Vary":"Origin"};
 if(origin&&!ORIGINS.has(origin))return fail("ORIGIN_NOT_ALLOWED","Origin is not allowed.",403,cors);
 const action=url.pathname.match(AUTH)?.[1];
 const configured=env.IDENTITY_ENABLED==="1"&&typeof env.IDENTITY_API?.fetch==="function";
 // Production clients may discover that a form is intentionally unavailable without submitting a password.
 if(action==="status"&&request.method==="GET"){
  const closed={serviceConfigured:false,staffLogin:false,legacySignup:false,passwordLogin:false,verifiedSignup:false};
  if(!configured||!origin||origin==="https://velcenter.pages.dev")return json({success:true,data:closed},200,cors);
  try{
   const r=await env.IDENTITY_API.fetch(new Request("https://velnox-identity.internal/api/auth/status",{headers:{Origin:origin},signal:AbortSignal.timeout(4000),redirect:"manual"}));
   if(r.ok){const b=await r.json();if(b?.success===true&&b.data?.serviceConfigured===true){
      return json({success:true,data:{...closed,serviceConfigured:true,passwordLogin:b.data.passwordLogin===true,verifiedSignup:b.data.verifiedSignup===true}},200,cors);
   }}
  }catch{}
  return json({success:true,data:closed},200,cors);
 }
 // Authenticate only at the specific approved candidate endpoints. Everything else is closed.
 const allowedMethod=METHODS.get(action);
 if(request.method==="OPTIONS"){
  const method=request.headers.get("Access-Control-Request-Method");
  const headers=(request.headers.get("Access-Control-Request-Headers")||"").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
  if(!origin||!["GET","POST","PUT","PATCH","DELETE"].includes(method)||headers.some(h=>!ALLOWED_HEADERS.has(h)))
   return fail("PREFLIGHT_NOT_ALLOWED","Preflight is not allowed.",403,cors);
  return new Response(null,{status:204,headers:{...cors,"Access-Control-Allow-Methods":method,"Access-Control-Allow-Headers":headers.join(", "),"Access-Control-Max-Age":"300"}});
 }
 // Do not accept a write from a caller with no trusted browser origin.
 if(request.method!=="GET"&&!origin)return fail("ORIGIN_REQUIRED","Trusted origin is required.",403,cors);
 if(!configured||!allowedMethod||origin==="https://velcenter.pages.dev")return fail("SERVICE_NOT_READY",unavailable,503,cors);
 if(request.method!==allowedMethod)return fail("METHOD_NOT_ALLOWED","Method not allowed.",405,{...cors,Allow:allowedMethod});
 if(!origin)return fail("ORIGIN_REQUIRED","Trusted origin is required.",403,cors);
 if(url.search)return fail("INVALID_REQUEST","Unexpected query parameters.",400,cors);
 // Never forward arbitrary URLs or unreviewed legacy routes. The production candidate still
 // enforces password/DB/rate/Turnstile gates, and staff routes are excluded here.
 try{
  if(request.method==="POST"){
   if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))return fail("INVALID_REQUEST","JSON required.",415,cors);
   if(Number(request.headers.get("Content-Length")||0)>16384)return fail("PAYLOAD_TOO_LARGE","Request too large.",413,cors);
  }
  const headers=new Headers();
  for(const name of ["Origin","Content-Type","Cookie","CF-Connecting-IP"]) {
   const value=request.headers.get(name);
   if(value)headers.set(name,value);
  }
  let body;
  if(request.method==="POST"&&request.body){
   const reader=request.body.getReader(),chunks=[];let size=0;
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
    if(size>16384){await reader.cancel();return fail("PAYLOAD_TOO_LARGE","Request too large.",413,cors);}chunks.push(value);}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}body=bytes;
  }
  const upstream=await env.IDENTITY_API.fetch(new Request("https://velnox-identity.internal/api/auth/"+action,
    {method:request.method,headers,body,redirect:"manual"}));
  if(upstream.status>=300&&upstream.status<400)return fail("SERVICE_NOT_READY",unavailable,503,cors);
  const responseBody=await upstream.json();
  // Browser authentication returns user info but not bearer or refresh tokens in response bodies.
  if(responseBody?.data&&typeof responseBody.data==="object"){
   delete responseBody.data.tokens;
   delete responseBody.data.accessToken;
   delete responseBody.data.refreshToken;
  }
  if(upstream.status>=500)return fail("SERVICE_NOT_READY",unavailable,503,cors);
  const outgoing=json(responseBody,upstream.status,cors);
  for(const cookie of upstream.headers.getSetCookie?.()??upstream.headers.getAll?.("Set-Cookie")??[]){
    if(/^velnox_(?:session|refresh)=[^;]*;/.test(cookie)&&!/;\s*Domain=/i.test(cookie)&&/;\s*HttpOnly(?:;|$)/i.test(cookie)&&/;\s*Secure(?:;|$)/i.test(cookie))
      outgoing.headers.append("Set-Cookie",cookie);
  }
  const retry=upstream.headers.get("Retry-After");
  if(retry&&/^\d{1,5}$/.test(retry))outgoing.headers.set("Retry-After",retry);
  return outgoing;
 }catch{return fail("SERVICE_NOT_READY",unavailable,503,cors);}
}
