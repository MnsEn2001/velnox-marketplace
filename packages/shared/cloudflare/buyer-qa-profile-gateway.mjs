const ORIGIN="https://velshop.pages.dev",ROOT="/api/buyer-qa/",COOKIE="velnox_session",IMG=new Set(["image/webp","image/png","image/jpeg"]);
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status,code)=>Response.json({success:false,error:{code,message:"Buyer account request could not be completed."}},{status,headers});
function cookie(raw){
 if(!raw||raw.length>8192)return null;
 const values=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));
 return values.length===1&&/^[A-Za-z0-9._~-]{1,4096}$/.test(values[0].slice(COOKIE.length+1))?values[0]:null;
}
async function bounded(req,max){
 if(!req.body||Number(req.headers.get("Content-Length"))>max)throw Error("limit");
 const reader=req.body.getReader();let size=0,parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error("limit");}parts.push(value);}}
 finally{reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;
}
export async function buyerQaProfileGateway({request:req,env}){
 const u=new URL(req.url),route=u.pathname.slice(ROOT.length);
 const profile=route==="profile",upload=/^upload\/(?:avatar|cover)$/.test(route),media=/^media\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(route);
 if(u.origin!==ORIGIN||!u.pathname.startsWith(ROOT)||(!profile&&!upload&&!media))return fail(404,"NOT_FOUND");
 if(u.search&&(!media||u.searchParams.size!==1||!/^\d{1,16}$/.test(u.searchParams.get("v")??"")))return fail(400,"VALIDATION_ERROR");
 if((profile&&!["GET","PUT"].includes(req.method))||(upload&&req.method!=="POST")||(media&&req.method!=="GET"))return fail(405,"METHOD_NOT_ALLOWED");
 const origin=req.headers.get("Origin");
 if((origin&&origin!==ORIGIN)||(req.method!=="GET"&&origin!==ORIGIN)||req.headers.get("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
 if(!env?.VELNOX_API?.fetch)return fail(503,"UNAVAILABLE");
 const own=cookie(req.headers.get("Cookie"));if(!own)return fail(401,"UNAUTHORIZED");
 const h=new Headers({Origin:ORIGIN,Cookie:own,Accept:media?"image/*":"application/json"});
 let body;
 if(req.method!=="GET"){
   const type=req.headers.get("Content-Type")??"";
   if(upload?!IMG.has(type):!/^application\/json(?:\s*;|$)/i.test(type))return fail(415,"VALIDATION_ERROR");
   try{body=await bounded(req,upload?5*1024*1024:4096);}catch{return fail(413,"PAYLOAD_TOO_LARGE");}
   h.set("Content-Type",type);
 }
 try{
   const res=await env.VELNOX_API.fetch(new Request("https://velnox-api.ma0979354966-js91934.workers.dev"+u.pathname,{method:req.method,headers:h,body,redirect:"manual"}));
   if(res.status>=300&&res.status<400)return fail(503,"UNAVAILABLE");
   if(!res.ok){const payload=await res.json().catch(()=>null);return fail(res.status>=400&&res.status<=599?res.status:503,/^[A-Z_]{1,60}$/.test(payload?.error?.code??"")?payload.error.code:"REQUEST_FAILED");}
   if(media){
     const type=res.headers.get("Content-Type"),size=Number(res.headers.get("Content-Length"));
     if(!IMG.has(type)||!Number.isInteger(size)||size<1||size>5*1024*1024||!res.body)return fail(503,"UNAVAILABLE");
     return new Response(res.body,{headers:{...headers,"Content-Type":type,"Content-Length":String(size),"Cross-Origin-Resource-Policy":"same-origin"}});
   }
   const v=await res.json(),d=v?.data;
   if(v?.success!==true||!d||typeof d.id!=="string")return fail(503,"UNAVAILABLE");
   const image=x=>typeof x==="string"&&/^\/api\/buyer-qa\/media\/[a-f0-9-]{36}$/.test(x)?x:null;
   return Response.json({success:true,data:{id:d.id,name:d.name??null,email:d.email??null,phone:d.phone??null,memberSince:d.memberSince??null,avatarUrl:image(d.avatarUrl),coverUrl:image(d.coverUrl)}},{status:res.status,headers});
 }catch{return fail(503,"UNAVAILABLE");}
}
