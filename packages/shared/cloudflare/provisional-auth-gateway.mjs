const origin="https://velshop.pages.dev",upstream="https://velnox-identity.internal";
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Provisional account unavailable."}},{status,headers:safe});
const bearer=/^Bearer [0-9a-f]{64}$/;
const session=/^velnox_provisional=(?:[0-9a-f]{64})?; Path=\/api\/auth\/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=(?:0|86400)$/;

export async function provisionalAuthGateway({request,env}){
  const url=new URL(request.url),match=/^\/api\/(auth|mobile-auth)\/provisional\/(status|register|login|me|logout|seller|seller-enroll|change-password|session-summary|revoke-other-sessions)$/.exec(url.pathname);
  if(url.origin!==origin||url.search||!match)return fail(404,"NOT_FOUND");
  const [,namespace,operation]=match,surface=namespace==="auth"?"web":"mobile",read=["status","me","seller","session-summary"].includes(operation);
  if(surface==="mobile"&&(operation==="seller"||operation==="seller-enroll"))return fail(404,"NOT_FOUND");
  if(request.method!==(read?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  if(!env.VELNOX_API)return fail(503,"UNAVAILABLE");
  const send=new Headers({"X-Velnox-Provisional-Gateway":"1"});
  const auth=request.headers.get("Authorization"),rawCookie=request.headers.get("Cookie");
  if(surface==="web"){
    const source=request.headers.get("Origin");
    if(auth||(source&&source!==origin)||(!read&&source!==origin)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
    send.set("Origin",origin);
    if(["me","logout","seller","seller-enroll","change-password","session-summary","revoke-other-sessions"].includes(operation)){
      const values=(rawCookie??"").split(";").map(v=>v.trim()).filter(v=>/^velnox_provisional=[a-f0-9]{64}$/.test(v));
      if(values.length>1)return fail(403,"FORBIDDEN");
      if(values[0])send.set("Cookie",values[0]);
    }
  }else{
    if(request.headers.has("Origin")||request.headers.has("Cookie")||request.headers.has("Sec-Fetch-Site")||
       (auth&&(!["me","logout","change-password","session-summary","revoke-other-sessions"].includes(operation)||!bearer.test(auth))))return fail(403,"FORBIDDEN");
    if(auth)send.set("Authorization",auth);
  }
  if(operation==="session-summary"||operation==="revoke-other-sessions"){
    const owner=request.headers.get("X-Velnox-Session-Owner");
    if(surface==="web"?!send.has("Cookie"):!send.has("Authorization"))return fail(401,"UNAUTHORIZED");
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??""))return fail(400,"VALIDATION_ERROR");
    send.set("X-Velnox-Session-Owner",owner);
  }
  if(operation==="change-password"){
    const owner=request.headers.get("X-Velnox-Password-Owner");
    if(surface==="web"?!send.has("Cookie"):!send.has("Authorization"))return fail(401,"UNAUTHORIZED");
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??""))return fail(400,"VALIDATION_ERROR");
    send.set("X-Velnox-Password-Owner",owner);
  }
  const ip=request.headers.get("CF-Connecting-IP");
  if(ip&&/^[0-9a-f:.]{3,45}$/i.test(ip))send.set("CF-Connecting-IP",ip);
  let body;
  if(["register","login","seller-enroll","change-password","revoke-other-sessions"].includes(operation)){
    const content=request.headers.get("Content-Type")??"";
    if(!/^application\/json(?:;|$)/i.test(content)||!request.body||Number(request.headers.get("Content-Length"))>4096)return fail(400,"VALIDATION_ERROR");
    send.set("Content-Type",content);body=request.body;
  }
  try{
    const response=await env.VELNOX_API.fetch(new Request(upstream+"/api/provisional-auth/"+surface+"/"+operation,{method:request.method,headers:send,body,duplex:"half",redirect:"manual"}));
    if(response.status>=300&&response.status<400)return fail(503,"UNAVAILABLE");
    const result=await response.json().catch(()=>null);
    if(!result||(!response.ok&&typeof result.error?.code!=="string")||(response.ok&&result.success!==true))
      return fail(503,"UNAVAILABLE");
    const headers={...safe};
    const set=response.headers.get("Set-Cookie");
    if(surface==="web"&&response.ok&&["login","logout","change-password"].includes(operation)){
      if(!set||!session.test(set))return fail(503,"UNAVAILABLE");
      headers["Set-Cookie"]=set;
    }
    if(["session-summary","revoke-other-sessions"].includes(operation)&&response.ok){
      const d=result.data,keys=["webCount","mobileCount","sellerCount","otherCount",...(operation==="revoke-other-sessions"?["revokedCount"]:[])];
      if(!d||d.owner!==send.get("X-Velnox-Session-Owner")||d.currentSurface!==surface||typeof d.currentExpiresAt!=="string"||!Number.isFinite(Date.parse(d.currentExpiresAt))||
       keys.some(k=>!Number.isSafeInteger(d[k])||d[k]<0)||d.webCount+d.mobileCount+d.sellerCount!==d.otherCount+1)return fail(503,"UNAVAILABLE");
      return Response.json({success:true,data:{owner:d.owner,currentSurface:d.currentSurface,currentExpiresAt:d.currentExpiresAt,...Object.fromEntries(keys.map(k=>[k,d[k]]))}},{status:response.status,headers});
    }
    if(operation==="change-password"&&response.ok){
      if(result.data?.owner!==send.get("X-Velnox-Password-Owner")||result.data?.changed!==true||result.data?.reauthenticate!==true||
       (surface==="web"&&set!=="velnox_provisional=; Path=/api/auth/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=0"))return fail(503,"UNAVAILABLE");
      return Response.json({success:true,data:{owner:result.data.owner,changed:true,reauthenticate:true}},{status:response.status,headers});
    }
    return Response.json(result,{status:response.status,headers});
  }catch{return fail(503,"UNAVAILABLE");}
}
