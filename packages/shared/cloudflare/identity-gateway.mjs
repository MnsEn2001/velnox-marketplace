// Explicit same-origin auth gateway for existing Cloudflare Pages portals.
// No credentials, token values or request bodies are logged.
const ORIGINS = new Set(["https://velshop.pages.dev","https://velseller.pages.dev","https://velcenter.pages.dev"]);
const METHODS = new Map([["status","GET"],["me","GET"],["password-login","POST"],["password-register","POST"],["google/start","POST"],["google/callback","GET"],["email/start","POST"],["email/complete","POST"],["refresh","POST"],["logout","POST"]]);
const UPSTREAM = "https://velnox-api.ma0979354966-js91934.workers.dev";
const COOKIE_NAMES = new Set(["velnox_session","velnox_refresh"]);
const GOOGLE_STATE="__Host-velnox_google_state";
const SHOP="https://velshop.pages.dev";
const QA_RETURN=SHOP+"/auth?qa=1";
const CALLBACKS=new Set([QA_RETURN, ...["google_failed","google_conflict","google_cancelled"].map(e=>QA_RETURN+"&error="+e)]);
const getSetCookies=res=>typeof res.headers.getSetCookie==="function"?res.headers.getSetCookie():typeof res.headers.getAll==="function"?res.headers.getAll("Set-Cookie"):[];
const MAX = 16 * 1024;
const BODY_FIELDS = new Map([
  ["password-login", ["email","password","turnstileToken"]],
  ["password-register", ["email","name","password","turnstileToken"]],
  ["google/start",["turnstileToken"]],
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
function cookieHeader(input,googleCallback=false) {
  return (input||"").split(";").map(x=>x.trim()).filter(x=> {
    const eq=x.indexOf("=");
    return eq>0&&(googleCallback?x.slice(0,eq)===GOOGLE_STATE&&/^[a-f0-9]{64}$/.test(x.slice(eq+1)):COOKIE_NAMES.has(x.slice(0,eq))&&/^[a-zA-Z0-9._~-]{1,4096}$/.test(x.slice(eq+1)));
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
function googleCookie(raw,clearOnly=false) {
  const pair=raw.split(";")[0].trim();
  if(!pair.startsWith(GOOGLE_STATE+"="))return null;
  const value=pair.slice(GOOGLE_STATE.length+1);
  if(clearOnly?value!=="":!/^[a-f0-9]{64}$/.test(value))return null;
  return `${GOOGLE_STATE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${clearOnly?0:600}`;
}
function allowedAuthorizationUrl(value){
  if(typeof value!=="string"||value.length>4096)return false;
  try {
    const u=new URL(value);
    const keys=["client_id","redirect_uri","response_type","scope","state","nonce","code_challenge","code_challenge_method","prompt"];
    if([...u.searchParams.keys()].length!==keys.length||keys.some(k=>u.searchParams.getAll(k).length!==1))return false;
    return u.origin==="https://accounts.google.com"&&u.pathname==="/o/oauth2/v2/auth"&&!u.username&&!u.password&&!u.hash&&
      /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(u.searchParams.get("client_id")??"")&&u.searchParams.get("prompt")==="select_account"&&
      u.searchParams.get("redirect_uri")===SHOP+"/api/auth/google/callback"&&u.searchParams.get("response_type")==="code"&&
      u.searchParams.get("scope")==="openid email profile"&&u.searchParams.get("code_challenge_method")==="S256"&&
      /^[a-f0-9]{64}$/.test(u.searchParams.get("state")??"")&&/^[a-f0-9]{64}$/.test(u.searchParams.get("nonce")??"")&&
      /^[A-Za-z0-9_-]{43}$/.test(u.searchParams.get("code_challenge")??"");
  }catch{return false;}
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
  if(!ORIGINS.has(url.origin)||!url.pathname.startsWith("/api/auth/"))return failure(404,"NOT_FOUND","Not found.");
  const route=url.pathname.slice("/api/auth/".length);
  const googleStart=route==="google/start",googleCallback=route==="google/callback";
  if((googleStart||googleCallback)&&url.origin!==SHOP)return failure(404,"NOT_FOUND","Not found.");
  if(!googleCallback&&url.search)return failure(404,"NOT_FOUND","Not found.");
  let callbackQuery="";
  if(googleCallback){
    // OAuth browser navigation may include provider-added parameters; forward only
    // bounded code/state/error, never attacker-chosen origin or redirect URI.
    if(url.search.length>8192)return failure(400,"VALIDATION_ERROR","Invalid request.");
    const q=new URLSearchParams();
    for(const key of ["state","code","error"]){
      const values=url.searchParams.getAll(key);
      if(values.length>1||values.some(v=>v.length>2048))return failure(400,"VALIDATION_ERROR","Invalid request.");
      if(values.length===1)q.set(key,values[0]);
    }
    if(!/^[a-f0-9]{64}$/.test(q.get("state")??"")||q.has("code")===q.has("error"))return failure(400,"VALIDATION_ERROR","Invalid request.");
    callbackQuery="?"+q.toString();
  }
  const method=METHODS.get(route);
  if(!method)return failure(404,"NOT_FOUND","Authentication route not enabled.");
  if(request.method!==method)return failure(405,"METHOD_NOT_ALLOWED","Method not allowed.");
  // Header must be the actual first-party destination for every mutation.
  const origin=request.headers.get("Origin");
  if((origin&&origin!==url.origin)||(method==="POST"&&origin!==url.origin)||(!googleCallback&&request.headers.get("Sec-Fetch-Site")==="cross-site"))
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
  const cookie=route==="status"||googleStart?"":cookieHeader(request.headers.get("Cookie"),googleCallback);
  if(cookie)forward.set("Cookie",cookie);
  try {
    const res=await env.VELNOX_API.fetch(new Request(UPSTREAM+url.pathname+callbackQuery,{method,headers:forward,body,redirect:"manual"}));
    if(googleCallback&&res.status===303){
      const target=res.headers.get("Location");
      if(!CALLBACKS.has(target))return unavailable();
      const out=new Headers(headers);out.set("Location",target);
      const cookies=getSetCookies(res).map(line=>googleCookie(line,true)||(target===QA_RETURN?secureCookie(line):null)).filter(Boolean);
      if(target===QA_RETURN&&([GOOGLE_STATE,"velnox_session","velnox_refresh"].some(name=>cookies.filter(v=>v.startsWith(name+"=")).length!==1)||
        cookies.some(v=>/^velnox_(session|refresh)=;/.test(v))))return unavailable();
      for(const value of cookies)out.append("Set-Cookie",value);
      return new Response(null,{status:303,headers:out});
    }
    if(res.status>=300&&res.status<400)return unavailable();
    const payload=await res.json();
    if(!payload||typeof payload!=="object")return unavailable();
    const outHeaders=new Headers(headers);
    if(res.ok&&["password-login","refresh","logout"].includes(route)){
      for(const line of getSetCookies(res)) {const value=secureCookie(line);if(value)outHeaders.append("Set-Cookie",value);}
    }
    if(!res.ok||payload.success!==true) {
      const code=typeof payload.error?.code==="string"&&/^[A-Z_]{1,80}$/.test(payload.error.code)?payload.error.code:"REQUEST_FAILED";
      return failure(res.status>=400&&res.status<600?res.status:503,code,"Authentication request could not be completed.");
    }
    // Only these fields are returned to the browser. Never forward access or refresh token JSON.
    const data=payload.data||{};
    if(googleStart){
      if(!allowedAuthorizationUrl(data.authorizationUrl))return unavailable();
      const stateCookies=getSetCookies(res).map(line=>googleCookie(line)).filter(Boolean);
      if(stateCookies.length!==1)return unavailable();
      outHeaders.append("Set-Cookie",stateCookies[0]);
      return Response.json({success:true,data:{authorizationUrl:data.authorizationUrl}},{status:res.status,headers:outHeaders});
    }
    if(googleCallback)return unavailable();
    const safeData= route==="status"?{
      serviceConfigured:data.serviceConfigured===true,staffLogin:false,legacySignup:false,passwordLogin:data.passwordLogin===true,verifiedSignup:data.verifiedSignup===true,...(data.qaPasswordSignup===true&&url.origin===SHOP?{qaPasswordSignup:true,qaPasswordTurnstileRequired:data.qaPasswordTurnstileRequired!==false}:{}),...(data.qaGoogleLogin===true&&url.origin===SHOP?{qaGoogleLogin:true}:{})
    }:route==="me"?{user:publicUser(data.user??data)}:route==="password-login"?{user:publicUser(data.user)}:{};
    return Response.json({success:true,data:safeData},{status:res.status,headers:outHeaders});
  } catch {return unavailable();}
}
