// Explicit same-origin browser routes for the isolated QA checkout only.
// No OAuth tokens, Stripe webhooks, profile, arbitrary forwarding or primary
// marketplace writes are exposed here.
const SITE="https://velshop.pages.dev";
const UPSTREAM="https://velnox-api.ma0979354966-js91934.workers.dev";
const PREFIX="/api/buyer-qa/";
const METHODS=new Map([["status","GET"],["cart","GET"],["cart/add","POST"],["cart/remove","POST"],["addresses","GET"],["addresses/create","POST"],["shipping/quote","POST"],["checkout","POST"]]);
const CART_ADDRESS_ID=/^(?:cart\/item|addresses)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHECKOUT_ID=/^checkout\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function methodFor(path,requestMethod){if(!path.startsWith(PREFIX))return;const route=path.slice(PREFIX.length);if(CART_ADDRESS_ID.test(route)){const allowed=route.startsWith("cart/item/")?["PUT","DELETE"]:["DELETE"];return requestMethod===undefined?allowed[0]:allowed.includes(requestMethod)?requestMethod:allowed[0];}return METHODS.get(route)||(CHECKOUT_ID.test(route)?"GET":undefined);}
export function isBuyerQaCheckoutRoute(path){return !!methodFor(path);}
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const error=(status,code)=>Response.json({success:false,error:{code,message:"Buyer QA request could not be completed."}},{status,headers});
const MAX=16384;
async function boundedBody(request){
 if(!request.body||Number(request.headers.get("Content-Length"))>MAX)throw Error("invalid body");
 const reader=request.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,result="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX){await reader.cancel();throw Error("oversized");}result+=decoder.decode(value,{stream:true});}return result+decoder.decode();}
 finally{reader.releaseLock();}
}
/** The caller passes the one approved service binding explicitly (same identity
 * worker/QA database). No generic external HTTP or browser-supplied upstream. */
export async function buyerQaCheckoutGateway({request,binding}){
 const url=new URL(request.url),method=methodFor(url.pathname,request.method);
 if(url.origin!==SITE||url.search||!method)return error(404,"NOT_FOUND");
 if(request.method!==method)return error(405,"METHOD_NOT_ALLOWED");
 const origin=request.headers.get("Origin");
 if((origin&&origin!==SITE)||(["POST","PUT","DELETE"].includes(method)&&origin!==SITE)||request.headers.get("Sec-Fetch-Site")==="cross-site")return error(403,"FORBIDDEN");
 if(!binding?.fetch)return error(503,"BUYER_QA_NOT_READY");
 const forward=new Headers({Accept:"application/json",Origin:SITE});
 // Only HttpOnly session token. Refresh is a separate first-party auth route.
 const cookies=(request.headers.get("Cookie")||"").split(";").map(v=>v.trim()).filter(v=>/^velnox_session=[A-Za-z0-9._~-]{1,4096}$/.test(v));
 if(cookies.length!==1)return error(401,"UNAUTHORIZED");
 forward.set("Cookie",cookies[0]);
 let body;
 if(method==="POST"||method==="PUT"){
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")||""))return error(415,"VALIDATION_ERROR");
  try{const parsed=JSON.parse(await boundedBody(request));if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error("invalid");body=JSON.stringify(parsed);}catch{return error(400,"VALIDATION_ERROR");}
  forward.set("Content-Type","application/json");
 }
 try{
  const response=await binding.fetch(new Request(UPSTREAM+url.pathname,{method,headers:forward,body,redirect:"manual"}));
  if(response.status<200||response.status>=300&&response.status<400)return error(503,"BUYER_QA_NOT_READY");
  const result=await response.json();
  if(!result||typeof result!=="object")return error(503,"BUYER_QA_NOT_READY");
  if(!response.ok||result.success!==true){
    const code=typeof result?.error?.code==="string"&&/^[A-Z_]{1,80}$/.test(result.error.code)?result.error.code:"BUYER_QA_REQUEST_FAILED";
    return error(response.status>=400&&response.status<600?response.status:503,code);
  }
  return Response.json({success:true,data:result.data},{status:response.status,headers});
 }catch{return error(503,"BUYER_QA_NOT_READY");}
}
