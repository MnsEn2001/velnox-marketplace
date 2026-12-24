const site="https://velshop.pages.dev",inside="https://velnox-identity.internal";
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Marketplace checkout unavailable."}},{status,headers});
const client=/^\/api\/(auth|mobile-auth)\/provisional\/commerce\/checkout\/(status|quote|start|order)$/;
const signed="/api/stripe-sandbox/primary";
export async function primaryCheckoutGateway({request,env}){
  const url=new URL(request.url),m=client.exec(url.pathname),webhook=url.pathname===signed;
  if(url.origin!==site||url.search||(!m&&!webhook))return fail(404,"NOT_FOUND");
  const operation=webhook?"webhook":m[2],surface=webhook?"stripe":m[1]==="auth"?"web":"mobile";
  const read=operation==="status";
  if(request.method!==(read?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  // Reconciliation can stay enabled after new checkouts are paused, so
  // a verified terminal Stripe event can still release/commit existing holds.
  const existing=operation==="order"||webhook;
  if(!env.VELNOX_API||env.PRIMARY_CHECKOUT_RECONCILE_ENABLED!=="1"||
    (!existing&&env.PRIMARY_CHECKOUT_ENABLED!=="1"))return fail(503,"CHECKOUT_NOT_READY");
  const h=new Headers({"X-Velnox-Primary-Checkout-Gateway":"1"});
  if(webhook){
    const sig=request.headers.get("Stripe-Signature");
    if(request.headers.has("Authorization")||request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("X-Velnox-Checkout-Owner")||!sig||sig.length>4096)return fail(403,"FORBIDDEN");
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
    const expected=request.headers.get("X-Velnox-Checkout-Owner");
    if((surface==="web"||expected!==null)&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(expected??""))return fail(400,"VALIDATION_ERROR");
    if(expected!==null)h.set("X-Velnox-Checkout-Owner",expected);
  }
  if(!read){
    const type=request.headers.get("Content-Type")??"";
    const max=webhook?65536:16384;
    if(!/^application\/json(?:\s*;|$)/i.test(type)||!request.body||Number(request.headers.get("Content-Length"))>max)return fail(400,"VALIDATION_ERROR");
    h.set("Content-Type",type);
  }
  try{
    const r=await env.VELNOX_API.fetch(new Request(inside+"/api/primary-checkout/"+surface+"/"+operation,{method:request.method,headers:h,body:read?undefined:request.body,duplex:"half",redirect:"manual"}));
    if(r.status>=300&&r.status<400)return fail(503,"CHECKOUT_NOT_READY");
    const payload=await r.json().catch(()=>null);
    if(!payload||(r.ok?payload.success!==true:typeof payload.error?.code!=="string"))return fail(503,"CHECKOUT_NOT_READY");
    if(r.ok&&h.has("X-Velnox-Checkout-Owner")&&payload.data?.owner!==h.get("X-Velnox-Checkout-Owner"))return fail(503,"CHECKOUT_NOT_READY");
    return Response.json(payload,{status:r.status,headers});
  }catch{return fail(503,"CHECKOUT_NOT_READY");}
}
