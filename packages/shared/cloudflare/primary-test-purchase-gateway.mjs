const site="https://velshop.pages.dev",inside="https://velnox-identity.internal";
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Test purchase unavailable."}},{status,headers});
const client=/^\/api\/(auth|mobile-auth)\/provisional\/commerce\/test-purchase\/(status|issue|start|receipt)$/;
const signed="/api/stripe-sandbox/test-purchase";
export async function primaryTestPurchaseGateway({request,env}){
  const url=new URL(request.url),m=client.exec(url.pathname),webhook=url.pathname===signed;
  if(url.origin!==site||url.search||(!m&&!webhook))return fail(404,"NOT_FOUND");
  const operation=webhook?"webhook":m[2],surface=webhook?"stripe":m[1]==="auth"?"web":"mobile";
  const read=operation==="status";
  if(request.method!==(read?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  // Reconciliation and receipts remain enabled when new test purchases pause.
  const existing=operation==="receipt"||webhook;
  if(!env.VELNOX_API||env.PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED!=="1"||
    (!existing&&env.PRIMARY_TEST_PURCHASE_ENABLED!=="1"))return fail(503,"TEST_PURCHASE_NOT_READY");
  const h=new Headers({"X-Velnox-Test-Purchase-Gateway":"1"});
  if(webhook){
    const sig=request.headers.get("Stripe-Signature");
    if(request.headers.has("Authorization")||request.headers.has("Cookie")||request.headers.has("Origin")||!sig||sig.length>4096)return fail(403,"FORBIDDEN");
    h.set("Stripe-Signature",sig);
  }else if(surface==="web"){
    const origin=request.headers.get("Origin");
    if(request.headers.has("Authorization")||(origin&&origin!==site)||(!read&&origin!==site)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
    const cookies=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith("velnox_provisional="));
    if(cookies.length!==1||!/^velnox_provisional=[a-f0-9]{64}$/.test(cookies[0]))return fail(401,"UNAUTHORIZED");
    h.set("Cookie",cookies[0]);h.set("Origin",site);
  }else{
    const auth=request.headers.get("Authorization");
    if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
    if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return fail(401,"UNAUTHORIZED");
    h.set("Authorization",auth);
  }
  if(!webhook){
    const expected=request.headers.get("X-Velnox-Test-Purchase-Owner");
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(expected??""))return fail(400,"VALIDATION_ERROR");
    h.set("X-Velnox-Test-Purchase-Owner",expected);
  }
  if(!read){
    const type=request.headers.get("Content-Type")??"";
    const max=webhook?65536:16384;
    if(!/^application\/json(?:\s*;|$)/i.test(type)||!request.body||Number(request.headers.get("Content-Length"))>max)return fail(400,"VALIDATION_ERROR");
    h.set("Content-Type",type);
  }
  try{
    const r=await env.VELNOX_API.fetch(new Request(inside+"/api/primary-test-purchase/"+surface+"/"+operation,{method:request.method,headers:h,body:read?undefined:request.body,duplex:"half",redirect:"manual"}));
    if(r.status>=300&&r.status<400)return fail(503,"TEST_PURCHASE_NOT_READY");
    const payload=await r.json().catch(()=>null);
    if(!payload||(r.ok?payload.success!==true:typeof payload.error?.code!=="string"))return fail(503,"TEST_PURCHASE_NOT_READY");
    return Response.json(payload,{status:r.status,headers});
  }catch{return fail(503,"TEST_PURCHASE_NOT_READY");}
}
