// Same-origin Pages service binding; caller-supplied headers cannot authorize Worker access.
const sites={"https://velshop.pages.dev":{surface:"web",prefix:"provisional",session:"velnox_provisional"},"https://velseller.pages.dev":{surface:"seller-web",prefix:"provisional-seller",session:"velnox_provisional_seller"}};
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Social sign-in unavailable."}},{status,headers:safe});
const cookieValues=(header,name)=>(header??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(name+"="));
export const isPrimarySocialRequest=request=>/^\/api\/auth\/(?:provisional|provisional-seller)\/social\//.test(new URL(request.url).pathname);
export async function primarySocialGateway({request,env}){
 const u=new URL(request.url),site=sites[u.origin],matched=/^\/api\/auth\/(provisional|provisional-seller)\/social\/(google|line)\/(status|start|callback)$/.exec(u.pathname);
 if(!site||!matched||matched[1]!==site.prefix||u.username||u.password)return fail(404,"NOT_FOUND");
 const [,prefix,provider,operation]=matched;
 if(request.method!==(operation==="start"?"POST":"GET")||(operation!=="callback"&&u.search))return fail(405,"METHOD_NOT_ALLOWED");
 const source=request.headers.get("Origin");
 // Provider callback navigation legitimately comes from a different site. It is
 // authorized only by the Worker consuming the bound, one-time state.
 if(request.headers.has("Authorization")||(operation==="start"&&(source!==u.origin||request.headers.get("Sec-Fetch-Site")==="cross-site"))||
 (operation==="status"&&(source&&source!==u.origin||request.headers.get("Sec-Fetch-Site")==="cross-site"))||
 (operation==="callback"&&source&&source!==u.origin))return fail(403,"FORBIDDEN");
 if(!env.VELNOX_API)return fail(503,"UNAVAILABLE");
 const headers=new Headers({Origin:u.origin,"X-Velnox-Primary-Social-Gateway":"1"});
 const cookies=[];
 for(const name of operation==="start"||operation==="status"?[site.session]:operation==="callback"?["__Host-velnox_social_"+provider]:[]){
  const v=cookieValues(request.headers.get("Cookie"),name);
  if(v.length>1)return fail(403,"FORBIDDEN");
  if(v.length===1&&/^[a-zA-Z0-9_-]+=[a-f0-9]{64}$/.test(v[0]))cookies.push(v[0]);
 }
 if(cookies.length)headers.set("Cookie",cookies.join("; "));
 const ip=request.headers.get("CF-Connecting-IP");if(ip&&/^[a-f0-9:.]{3,45}$/i.test(ip))headers.set("CF-Connecting-IP",ip);
 if(operation==="start"){
  const ct=request.headers.get("Content-Type")??"";
  if(!/^application\/json(?:;|$)/i.test(ct)||!request.body||Number(request.headers.get("Content-Length"))>4096)return fail(400,"VALIDATION_ERROR");
  headers.set("Content-Type",ct);
 }
 try{
  const r=await env.VELNOX_API.fetch(new Request("https://velnox-identity.internal/api/primary-social/"+site.surface+"/"+provider+"/"+operation+u.search,{method:request.method,headers,body:operation==="start"?request.body:undefined,duplex:"half",redirect:"manual"}));
  const out=new Headers(safe),sets=r.headers.getSetCookie?.()??r.headers.getAll?.("Set-Cookie")??[];
  const stateName="__Host-velnox_social_"+provider;
  const stateSet=sets.filter(v=>v.startsWith(stateName+"="));
  const sessionSet=sets.filter(v=>v.startsWith(site.session+"="));
  if(sets.length!==stateSet.length+sessionSet.length||stateSet.length>1||sessionSet.length>1)return fail(503,"UNAVAILABLE");
  const stateRegex=new RegExp("^"+stateName+"=(?:[a-f0-9]{64})?; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=(?:0|600)$");
  const sessRegex=new RegExp("^"+site.session+"=[a-f0-9]{64}; Path=/api/auth/"+prefix+"; HttpOnly; Secure; SameSite=Strict; Max-Age=86400$");
  if(stateSet.some(v=>!stateRegex.test(v))||sessionSet.some(v=>!sessRegex.test(v)))return fail(503,"UNAVAILABLE");
  if(operation==="callback"&&r.status===303){
   const dest=new URL(r.headers.get("Location")??"",u.origin);
   const outcome=dest.searchParams.get("social"),reason=dest.searchParams.get("reason");
   const diagnostic=reason!==null&&outcome==="failed"&&provider==="google"&&/^G0[1-9]$/.test(reason)?"&reason="+reason:"";
   if(reason!==null&&!diagnostic)return fail(503,"UNAVAILABLE");
   if(dest.origin!==u.origin||dest.pathname!=="/auth"||dest.hash||dest.username||dest.password||
     !["signed-in","linked","conflict","not-linked","cancelled","failed","email-unavailable","needs-shop","password-set"].includes(outcome)||(outcome==="password-set"&&(site.surface!=="web"||provider!=="google"))||dest.search!==("?social="+outcome+(site.surface==="seller-web"?"&account=1":"")+diagnostic)||
     stateSet.length!==1||!stateSet[0].endsWith("Max-Age=0")||sessionSet.length!==(outcome==="signed-in"?1:0))return fail(503,"UNAVAILABLE");
   out.set("Location",dest.toString());for(const v of sets)out.append("Set-Cookie",v);
   return new Response(null,{status:303,headers:out});
  }
  if(r.status>=300&&r.status<400)return fail(503,"UNAVAILABLE");
  const data=await r.json().catch(()=>null);
  if(!data||r.ok&&data.success!==true||!r.ok&&typeof data.error?.code!=="string")return fail(503,"UNAVAILABLE");
  if(operation==="start"&&r.ok&&data.data?.unlinked===true){
   if(sets.length||data.data.otherSessionsRevoked!==true)return fail(503,"UNAVAILABLE");
   return Response.json({success:true,data:{unlinked:true,otherSessionsRevoked:true}},{status:200,headers:out});
  }else if(operation==="start"&&r.ok){
    if(stateSet.length!==1||!stateSet[0].endsWith("Max-Age=600")||sessionSet.length)return fail(503,"UNAVAILABLE");
    const dest=new URL(data.data?.authorizationUrl),expected=provider==="google"?"https://accounts.google.com/o/oauth2/v2/auth":"https://access.line.me/oauth2/v2.1/authorize";
    if(dest.origin+dest.pathname!==expected||dest.username||dest.password||dest.hash||dest.searchParams.get("redirect_uri")!==u.origin+"/api/auth/"+prefix+"/social/"+provider+"/callback")return fail(503,"UNAVAILABLE");
    out.append("Set-Cookie",stateSet[0]);
  }else if(sets.length)return fail(503,"UNAVAILABLE");
  return Response.json(data,{status:r.status,headers:out});
 }catch{return fail(503,"UNAVAILABLE");}
}
