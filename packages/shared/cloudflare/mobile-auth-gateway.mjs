// Canonical VelShop Pages only; browser authorizes, native client redeems PKCE.
// Never turn this into a general purpose Worker proxy.
const ORIGIN="https://velshop.pages.dev",UPSTREAM="https://velnox-identity.internal";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const failure=(status,code)=>Response.json({success:false,error:{code,message:"Mobile sign-in is not ready or could not be completed."}},{status,headers});
const b64=/^[A-Za-z0-9_-]{43}$/,hex=/^[a-f0-9]{64}$/,jwt=/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
async function body(request,fields){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")||"")||Number(request.headers.get("content-length"))>4096)throw Error();
 const reader=request.body?.getReader();if(!reader)throw Error();
 let n=0,raw="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>4096){await reader.cancel();throw Error();}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
 const o=JSON.parse(raw);if(!o||typeof o!=="object"||Array.isArray(o)||Object.keys(o).length!==fields.length||fields.some(k=>typeof o[k]!=="string"))throw Error();
 return o;
}
export async function mobileAuthGateway({request,env}){
 const url=new URL(request.url),route=url.pathname.split("/").at(-1);
 const fields={login:["email","password","turnstileToken"],register:["email","name","password","turnstileToken"],authorize:["challenge"],exchange:["code","verifier"],refresh:["refreshToken"],logout:["refreshToken"]};
 if(url.origin!==ORIGIN||url.search||!["status","login","register","authorize","exchange","me","refresh","logout"].includes(route)||url.pathname!=="/api/mobile-auth/"+route)return failure(404,"NOT_FOUND");
 if(request.method!==(["status","me"].includes(route)?"GET":"POST"))return failure(405,"METHOD_NOT_ALLOWED");
 if(!env.VELNOX_API)return failure(503,"UNAVAILABLE");
 const authorize=route==="authorize",auth=request.headers.get("Authorization"),cookie=request.headers.get("Cookie")||"";
 const forward=new Headers({"Accept":"application/json","X-Velnox-Mobile-Gateway":"v1"});
 if(authorize){
  if(request.headers.get("Origin")!==ORIGIN||request.headers.get("Sec-Fetch-Site")==="cross-site"||auth)return failure(403,"FORBIDDEN");
  const session=cookie.split(";").map(x=>x.trim()).filter(x=>/^velnox_session=[A-Za-z0-9._~-]{1,4096}$/.test(x));
  if(session.length!==1)return failure(401,"UNAUTHORIZED");
  forward.set("Origin",ORIGIN);forward.set("Cookie",session[0]);
 }else{
  // Native clients send no browser origin, no browser cookies. Never forward them.
  if(request.headers.has("Origin")||request.headers.has("Cookie")||request.headers.has("Sec-Fetch-Site"))return failure(403,"FORBIDDEN");
  if(route==="me"&&!auth)return failure(401,"UNAUTHORIZED");
  if(auth){if(!["me","logout"].includes(route)||auth.length>4096||!jwt.test(auth))return failure(403,"FORBIDDEN");forward.set("Authorization",auth);}
 }
 const ip=request.headers.get("CF-Connecting-IP");if(ip&&/^[0-9a-f:.]{3,45}$/i.test(ip))forward.set("CF-Connecting-IP",ip);
 let payload;
 if(!["status","me"].includes(route)){
  try{const data=await body(request,fields[route]);if(route==="authorize"&&!b64.test(data.challenge)||route==="exchange"&&(!hex.test(data.code)||!b64.test(data.verifier))||["refresh","logout"].includes(route)&&!hex.test(data.refreshToken))throw Error();payload=JSON.stringify(data);}catch{return failure(400,"VALIDATION_ERROR");}
  forward.set("Content-Type","application/json");
 }
 try{
  const res=await env.VELNOX_API.fetch(new Request(UPSTREAM+url.pathname,{method:request.method,headers:forward,body:payload,redirect:"manual"}));
  const json=await res.json().catch(()=>null);
  if(!res.ok||json?.success!==true||!json.data)return failure(res.status>=400&&res.status<600?res.status:503,/^[A-Z_]+$/.test(json?.error?.code||"")?json.error.code:"UNAVAILABLE");
  const d=json.data;
  if(authorize){if(!hex.test(d.code))return failure(503,"UNAVAILABLE");return Response.json({success:true,data:{code:d.code}},{headers});}
  const user=(u)=>u&&u.role==="customer"&&typeof u.id==="string"&&typeof u.email==="string"?{id:u.id,email:u.email,name:u.name??null,role:u.role,avatarUrl:null,createdAt:u.createdAt}:null;
  const tokens=(t)=>t&&typeof t.accessToken==="string"&&jwt.test("Bearer "+t.accessToken)&&hex.test(t.refreshToken)&&t.expiresIn===900?{accessToken:t.accessToken,refreshToken:t.refreshToken,tokenType:"Bearer",expiresIn:900}:null;
  let data;
  if(route==="status"){if(d.passwordLogin!==true||typeof d.loginTurnstileRequired!=="boolean"||typeof d.registerTurnstileRequired!=="boolean")return failure(503,"UNAVAILABLE");data={passwordLogin:true,loginTurnstileRequired:d.loginTurnstileRequired,registerTurnstileRequired:d.registerTurnstileRequired};}
  else if(route==="me"){const u=user(d.user);if(!u)return failure(503,"UNAVAILABLE");data={user:u};}
  else if(route==="exchange"||route==="login"){const u=user(d.user),t=tokens(d.tokens);if(!u||!t)return failure(503,"UNAVAILABLE");data={user:u,tokens:t};}
  else if(route==="refresh"){data=tokens(d);if(!data)return failure(503,"UNAVAILABLE");}
  else if(route==="register"){data={message:"Test account created; sign in to continue."};}
  else data={};
  // Explicit projection; no Set-Cookie, no redirect, no CORS.
  return Response.json({success:true,data},{headers,status:route==="register"?201:200});
 }catch{return failure(503,"UNAVAILABLE");}
}
