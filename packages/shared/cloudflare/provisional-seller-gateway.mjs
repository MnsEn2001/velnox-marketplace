const origin="https://velseller.pages.dev",upstream="https://velnox-identity.internal";
const safe={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Seller request unavailable."}},{status,headers:safe});
const session=/^velnox_provisional_seller=(?:[0-9a-f]{64})?; Path=\/api\/auth\/provisional-seller; HttpOnly; Secure; SameSite=Strict; Max-Age=(?:0|86400)$/;
export async function provisionalSellerGateway({request,env}){
 const url=new URL(request.url),operation=/^\/api\/auth\/provisional-seller\/(status|login|me|logout|categories|products(?:\/[a-f0-9-]{36}\/(?:stock|details|variants|submit-review))?|shops\/[a-f0-9-]{36}\/(?:drafts|profile))$/.exec(url.pathname)?.[1];
 if(url.origin!==origin||url.search||!operation)return fail(404,"NOT_FOUND");
 const products=!["status","login","me","logout"].includes(operation);
 const profile=operation.endsWith("/profile"),read=["status","me","categories","products"].includes(operation)||profile&&request.method==="GET",source=request.headers.get("Origin");
 if(request.method!==(read?"GET":(operation.endsWith("/stock")||operation.endsWith("/details")||operation.endsWith("/variants")||profile)?"PATCH":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
 if(request.headers.has("Authorization")||(source&&source!==origin)||(!read&&source!==origin)||request.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
 if(!env.VELNOX_API)return fail(503,"UNAVAILABLE");
 const headers=new Headers({Origin:origin,[products?"X-Velnox-Primary-Seller-Gateway":"X-Velnox-Provisional-Seller-Gateway"]:"1"});
 if(products||["me","logout"].includes(operation)){
  const cookies=(request.headers.get("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>/^velnox_provisional_seller=[a-f0-9]{64}$/.test(v));
  if(cookies.length>1)return fail(403,"FORBIDDEN");
  if(cookies[0])headers.set("Cookie",cookies[0]);
  if(products&&cookies[0]){
    const shop=request.headers.get("X-Velnox-Seller-Product-Shop");
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(shop??""))return fail(400,"VALIDATION_ERROR");
    headers.set("X-Velnox-Seller-Product-Shop",shop);
  }
 }
 const ip=request.headers.get("CF-Connecting-IP");if(ip&&/^[0-9a-f:.]{3,45}$/i.test(ip))headers.set("CF-Connecting-IP",ip);
 let body;
 if(operation.endsWith("/submit-review")&&request.body)return fail(400,"VALIDATION_ERROR");
 if(profile&&!read||operation==="login"||operation.endsWith("/stock")||operation.endsWith("/details")||operation.endsWith("/variants")||operation.endsWith("/drafts")){
  const content=request.headers.get("Content-Type")??"";
  if(!/^application\/json(?:;|$)/i.test(content)||!request.body||Number(request.headers.get("Content-Length"))>(products?20000:4096))return fail(400,"VALIDATION_ERROR");
  headers.set("Content-Type",content);body=request.body;
 }
 try{
  const response=await env.VELNOX_API.fetch(new Request(upstream+(products?"/api/primary-seller/":"/api/provisional-seller/")+operation,{method:request.method,headers,body,redirect:"manual",duplex:"half"}));
  const data=await response.json().catch(()=>null);
  if(!data||(response.ok?data.success!==true:response.status<400||typeof data.error?.code!=="string"))return fail(503,"UNAVAILABLE");
  const output={...safe};
  if(response.ok&&["login","logout"].includes(operation)){
   const cookie=response.headers.get("Set-Cookie");
   if(!cookie||!session.test(cookie))return fail(503,"UNAVAILABLE");
   output["Set-Cookie"]=cookie;
  }
  return Response.json(data,{status:response.status,headers:output});
 }catch{return fail(503,"UNAVAILABLE");}
}
