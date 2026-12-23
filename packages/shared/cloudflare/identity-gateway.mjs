// Explicit same-origin auth gateway for existing Cloudflare Pages portals.
// No credentials, token values or request bodies are logged.
const ORIGINS = new Set(["https://velshop.pages.dev","https://velseller.pages.dev","https://velcenter.pages.dev"]);
const METHODS = new Map([["status","GET"],["me","GET"],["password-login","POST"],["password-register","POST"],["email/start","POST"],["email/complete","POST"],["refresh","POST"],["logout","POST"]]);
const UPSTREAM = "https://velnox-api.ma0979354966-js91934.workers.dev";
const COOKIE_NAMES = new Set(["velnox_session","velnox_refresh"]);
const MAX = 16 * 1024;
const BODY_FIELDS = new Map([
  ["password-login", ["email","password","turnstileToken"]],
  ["password-register", ["email","name","password","turnstileToken"]],
  ["email/start", ["email","turnstileToken"]],
  ["email/complete", ["token","name","password","phone","turnstileToken"]],
  ["refresh", []], ["logout", []],
]);
const USER_FIELDS=["id","_id","name","email","phone","role","department","avatar","avatarUrl","coverUrl","createdAt","created_at","mustChangePassword","permissions"];
function publicUser(user) {
  if(!user||typeof user!=="object")return null;
  return Object.fromEntries(USER_FIELDS.filter(k=>Object.hasOwn(user,k)).map(k=>[k,user[k]]));
}

const headers = {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const failure = (status,code,message) => Response.json({success:false,error:{code,message}},{status,headers});
const unavailable = () => failure(503,"UNAVAILABLE","Authentication is not ready.");
function cookieHeader(input) {
  return (input||"").split(";").map(x=>x.trim()).filter(x=> {
    const eq=x.indexOf("=");
    return eq>0&&COOKIE_NAMES.has(x.slice(0,eq))&&/^[a-zA-Z0-9._~-]{1,4096}$/.test(x.slice(eq+1));
  }).join("; ");
}
function secureCookie(raw) {
  const pair=raw.split(";")[0].trim();
  const eq=pair.indexOf("=");
  if(eq<=0||!COOKIE_NAMES.has(pair.slice(0,eq))||!/^[a-zA-Z0-9._~-]{0,4096}$/.test(pair.slice(eq+1)))return null;
  const max=raw.match(/(?:^|;)\s*Max-Age=(\d+)(?:;|$)/i);
  if(!max)return null;
  const maxAge=Math.min(Number(max[1]),pair.startsWith("velnox_session=")?900:604800);
  return `${pair}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}
async function boundedBody(request) {
  if(!request.body)return "";
  if(Number(request.headers.get("Content-Length"))>MAX)throw new Error("oversized");
  const reader=request.body.getReader();let length=0;const decoder=new TextDecoder("utf-8",{fatal:true});let result="";
  try {
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;
      if(length>MAX){await reader.cancel();throw new Error("oversized");}
      result+=decoder.decode(value,{stream:true});}
    return result+decoder.decode();
  } finally {reader.releaseLock();}
}
/** @param {{request:Request,env:{VELNOX_API?:{fetch:(request:Request)=>Promise<Response>}}}} context */
export async function identityGateway({request,env}) {
  const url=new URL(request.url);
  if(!ORIGINS.has(url.origin)||url.search||!url.pathname.startsWith("/api/auth/"))return failure(404,"NOT_FOUND","Not found.");
  const route=url.pathname.slice("/api/auth/".length);
  const method=METHODS.get(route);
  if(!method)return failure(404,"NOT_FOUND","Authentication route not enabled.");
  if(request.method!==method)return failure(405,"METHOD_NOT_ALLOWED","Method not allowed.");
  // Header must be the actual first-party destination for every mutation.
  const origin=request.headers.get("Origin");
  if((origin&&origin!==url.origin)||(method==="POST"&&origin!==url.origin)||request.headers.get("Sec-Fetch-Site")==="cross-site")
    return failure(403,"FORBIDDEN","Origin is not allowed.");
  if(!env?.VELNOX_API)return unavailable(); // explicit authenticated service binding
  let body;
  if(method==="POST") {
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")||""))return failure(415,"VALIDATION_ERROR","Expected JSON.");
    try {
      const raw=JSON.parse(await boundedBody(request));
      if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).some(k=>!BODY_FIELDS.get(route)?.includes(k)||typeof raw[k]!=="string"))
        return failure(400,"VALIDATION_ERROR","Unexpected request fields.");
      body=JSON.stringify(raw);
    }
    catch {return failure(400,"VALIDATION_ERROR","Invalid or oversized request.");}
  }
  const forward=new Headers({Accept:"application/json",Origin:url.origin});
  if(body!==undefined)forward.set("Content-Type","application/json");
 const clientIp=request.headers.get("CF-Connecting-IP");
 if(clientIp&&/^[0-9a-f:.]{3,45}$/i.test(clientIp))forward.set("CF-Connecting-IP",clientIp);
  const cookie=route==="status"?"":cookieHeader(request.headers.get("Cookie"));
  if(cookie)forward.set("Cookie",cookie);
  try {
    const res=await env.VELNOX_API.fetch(new Request(UPSTREAM+url.pathname,{method,headers:forward,body,redirect:"manual"}));
    if(res.status>=300&&res.status<400)return unavailable();
    const payload=await res.json();
    if(!payload||typeof payload!=="object")return unavailable();
    const outHeaders=new Headers(headers);
    if(res.ok&&["password-login","refresh","logout"].includes(route)){
      for(const line of (typeof res.headers.getSetCookie==="function"?res.headers.getSetCookie():typeof res.headers.getAll==="function"?res.headers.getAll("Set-Cookie"):[])) {const value=secureCookie(line);if(value)outHeaders.append("Set-Cookie",value);}
    }
    if(!res.ok||payload.success!==true) {
      const code=typeof payload.error?.code==="string"&&/^[A-Z_]{1,80}$/.test(payload.error.code)?payload.error.code:"REQUEST_FAILED";
      return failure(res.status>=400&&res.status<600?res.status:503,code,"Authentication request could not be completed.");
    }
    // Only these fields are returned to the browser. Never forward access or refresh token JSON.
    const data=payload.data||{};
    const safeData= route==="status"?{
      serviceConfigured:data.serviceConfigured===true,staffLogin:false,legacySignup:false,passwordLogin:data.passwordLogin===true,verifiedSignup:data.verifiedSignup===true,...(data.qaPasswordSignup===true&&url.origin==="https://velshop.pages.dev"?{qaPasswordSignup:true,qaPasswordTurnstileRequired:data.qaPasswordTurnstileRequired!==false}:{})
    }:route==="me"?{user:publicUser(data.user??data)}:route==="password-login"?{user:publicUser(data.user)}:{};
    return Response.json({success:true,data:safeData},{status:res.status,headers:outHeaders});
  } catch {return unavailable();}
}
