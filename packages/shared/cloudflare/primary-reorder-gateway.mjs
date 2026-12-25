import {safeReorderBody,safeReorderResult} from "./primary-reorder.mjs";
const origin="https://velshop.pages.dev",path=/^\/api\/(auth|mobile-auth)\/provisional\/reorder$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Unable to add previous order to cart."}},{status,headers});
const statuses={400:["VALIDATION_ERROR"],401:["UNAUTHORIZED"],403:["FORBIDDEN"],404:["NOT_FOUND"],409:["REQUEST_CHANGED","ORDER_NOT_ELIGIBLE","CART_CHANGED","CART_LIMIT","PRODUCT_UNAVAILABLE","STOCK_UNAVAILABLE"],413:["PAYLOAD_TOO_LARGE"],415:["VALIDATION_ERROR"],429:["RATE_LIMITED"]};
export const isPrimaryReorderRequest=r=>path.test(new URL(r.url).pathname);
async function bounded(req){
 if(!req.body||Number(req.headers.get("Content-Length"))>512)return null;
 const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let text="",size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}return safeReorderBody(JSON.parse(text+decoder.decode()));}
 catch{return null;}finally{reader.releaseLock();}
}
export async function primaryReorderGateway({request,env}){
 const u=new URL(request.url),m=path.exec(u.pathname);if(u.origin!==origin||u.search||!m)return fail(404,"NOT_FOUND");
 if(request.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
 if(!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const surface=m[1]==="auth"?"web":"mobile",h=new Headers({"X-Velnox-Reorder-Gateway":"1","Content-Type":"application/json"});
 if(surface==="mobile"){
  if(request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
  const auth=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return fail(401,"UNAUTHORIZED");h.set("Authorization",auth);
 }else{
  if(request.headers.has("Authorization")||request.headers.get("Origin")!==origin||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  const c=(request.headers.get("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith("velnox_provisional="));
  if(c.length!==1||!/^velnox_provisional=[a-f0-9]{64}$/.test(c[0]))return fail(401,"UNAUTHORIZED");h.set("Origin",origin);h.set("Cookie",c[0]);
 }
 const owner=request.headers.get("X-Velnox-Reorder-Owner");if(!uuid.test(owner??""))return fail(400,"VALIDATION_ERROR");h.set("X-Velnox-Reorder-Owner",owner);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
 const body=await bounded(request);if(!body)return fail(400,"VALIDATION_ERROR");
 try{const r=await env.VELNOX_API.fetch(new Request("https://velnox-identity.internal/api/primary-reorder/"+surface+"/order",{method:"POST",headers:h,body:JSON.stringify(body),redirect:"manual"}));const p=await r.json().catch(()=>null);
  if(!r.ok){const code=p?.error?.code;return statuses[r.status]?.includes(code)?fail(r.status,code):fail(503,"MARKETPLACE_NOT_READY");}
  const data=p?.success===true?safeReorderResult(p.data,owner,body):null;return data?Response.json({success:true,data},{headers}):fail(503,"MARKETPLACE_NOT_READY");
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
