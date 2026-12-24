const buyer="https://velshop.pages.dev",seller="https://velseller.pages.dev",internal="https://velnox-identity.internal";
const U="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const buyerPath=new RegExp("^/api/(auth|mobile-auth)/provisional/commerce/(orders(?:/("+U+"))?)$");
const sellerPath=new RegExp("^/api/auth/provisional-seller/(orders(?:/("+U+"))?|order-credits)$");
const uuid=new RegExp("^"+U+"$");
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Order information unavailable."}},{status,headers:safe});
export function isPrimaryOrderRequest(request){const u=new URL(request.url);return buyerPath.test(u.pathname)||sellerPath.test(u.pathname);}
export async function primaryOrderGateway({request,env}){
 const u=new URL(request.url),b=buyerPath.exec(u.pathname),s=sellerPath.exec(u.pathname);
 const surface=b&&u.origin===buyer?(b[1]==="auth"?"web":"mobile"):s&&u.origin===seller?"seller-web":null;
 if(!surface)return fail(404,"NOT_FOUND");
 if(request.method!=="GET"||request.body)return fail(405,"METHOD_NOT_ALLOWED");
 const operation=b?b[2]:s[1],detail=operation.startsWith("orders/");
 const params=[...u.searchParams.entries()];
 if(params.length>1||params.length===1&&(detail||params[0][0]!=="cursor"||!uuid.test(params[0][1])))return fail(400,"VALIDATION_ERROR");
 if(env.PRIMARY_ORDER_READ_ENABLED!=="1"||!env.VELNOX_API)return fail(503,"MARKETPLACE_NOT_READY");
 const h=new Headers({"X-Velnox-Primary-Order-Gateway":"1"});
 if(surface==="mobile"){
  if(request.headers.has("X-Velnox-Order-Owner")||request.headers.has("Cookie")||request.headers.has("Origin")||request.headers.has("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
  const auth=request.headers.get("Authorization");if(!/^Bearer [a-f0-9]{64}$/.test(auth??""))return fail(401,"UNAUTHORIZED");h.set("Authorization",auth);
 }else{
  const origin=surface==="web"?buyer:seller,cookie=surface==="web"?"velnox_provisional":"velnox_provisional_seller";
  const supplied=request.headers.get("Origin");
  if(request.headers.has("Authorization")||(supplied&&supplied!==origin)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
  const c=(request.headers.get("Cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookie+"="));
  if(c.length!==1||!new RegExp("^"+cookie+"=[a-f0-9]{64}$").test(c[0]))return fail(401,"UNAUTHORIZED");
  const expected=request.headers.get("X-Velnox-Order-Owner");if(!uuid.test(expected??""))return fail(400,"VALIDATION_ERROR");
  h.set("X-Velnox-Order-Owner",expected);h.set("Origin",origin);h.set("Cookie",c[0]);
 }
 try{
  const r=await env.VELNOX_API.fetch(new Request(internal+"/api/primary-orders/"+surface+"/"+operation+(params.length?"?cursor="+params[0][1]:""),{headers:h,redirect:"manual"}));
  const data=await r.json().catch(()=>null);
  if(!data||(r.ok?data.success!==true:r.status<400||typeof data.error?.code!=="string"))return fail(503,"MARKETPLACE_NOT_READY");
  if(r.ok&&surface!=="mobile"&&data.data?.owner!==h.get("X-Velnox-Order-Owner"))return fail(503,"MARKETPLACE_NOT_READY");
  return Response.json(data,{status:r.status,headers:safe});
 }catch{return fail(503,"MARKETPLACE_NOT_READY");}
}
