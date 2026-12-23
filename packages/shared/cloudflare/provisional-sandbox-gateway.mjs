const site="https://velshop.pages.dev",inside="https://velnox-identity.internal";
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Sandbox checkout unavailable."}},{status,headers:safe});
const browser=/^\/api\/(auth|mobile-auth)\/provisional\/sandbox\/(status|cart|delivery|quote|start|order)$/;
export async function provisionalSandboxGateway({request,env}){
  const url=new URL(request.url),match=browser.exec(url.pathname);
  const webhook=url.pathname==="/api/stripe-sandbox/provisional";
  if(url.origin!==site||url.search||(!match&&!webhook))return fail(404,"NOT_FOUND");
  const surface=webhook?"stripe":match[1]==="auth"?"web":"mobile";
  const operation=webhook?"webhook":match[2];
  const read=operation==="status";
  if(request.method!==(read?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  if(env.PROVISIONAL_SANDBOX_CHECKOUT_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"SANDBOX_UNAVAILABLE");
  const h=new Headers({"X-Velnox-Provisional-Sandbox-Gateway":"1"});
  if(webhook){
    const signature=request.headers.get("Stripe-Signature");
    if(request.headers.has("Cookie")||request.headers.has("Authorization")||request.headers.has("Origin")||
       !signature||signature.length>4096)return fail(403,"FORBIDDEN");
    h.set("Stripe-Signature",signature);
  }else if(surface==="web"){
    const source=request.headers.get("Origin");
    if(request.headers.has("Authorization")||(source&&source!==site)||(!read&&source!==site)||
       request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
    const values=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional="));
    if(values.length!==1||!/^velnox_provisional=[0-9a-f]{64}$/.test(values[0]))return fail(401,"PROVISIONAL_SESSION_REQUIRED");
    h.set("Cookie",values[0]);h.set("Origin",site);
  }else{
    const auth=request.headers.get("Authorization");
    if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
    if(!/^Bearer [0-9a-f]{64}$/.test(auth??""))return fail(401,"PROVISIONAL_SESSION_REQUIRED");
    h.set("Authorization",auth);
  }
  if(!read){
    const type=request.headers.get("Content-Type")??"";
    if(!/^application\/json(?:;|$)/i.test(type)||!request.body||
      Number(request.headers.get("Content-Length"))>(webhook?65536:4096))return fail(400,"INVALID_INPUT");
    h.set("Content-Type",type);
  }
  try{
    const res=await env.VELNOX_API.fetch(new Request(inside+"/api/provisional-sandbox/"+surface+"/"+operation,
       {method:request.method,headers:h,body:read?undefined:request.body,duplex:"half",redirect:"manual"}));
    if(res.status>=300&&res.status<400)return fail(503,"SANDBOX_UNAVAILABLE");
    const payload=await res.json().catch(()=>null);
    if(!payload||(res.ok?payload.success!==true:typeof payload.error?.code!=="string"))return fail(503,"SANDBOX_UNAVAILABLE");
    return Response.json(payload,{status:res.status,headers:safe});
  }catch{return fail(503,"SANDBOX_UNAVAILABLE");}
}
