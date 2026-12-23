// The browser only uses canonical VelSeller over Pages, never a public Worker.
const ORIGIN="https://velseller.pages.dev", ROOT="/api/seller-qa/", COOKIE="__Host-velseller_qa", HEX=/^[a-f0-9]{64}$/,MAX=16*1024;
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const err=(status,code)=>new Response(JSON.stringify({success:false,error:{code,message:"Seller request could not be completed."}}),{status,headers});
const disabled=()=>new Response(JSON.stringify({success:true,data:{sellerLogin:false,serviceConfigured:false}}),{headers});
const readCookie=req=>{
 const raw=req.headers.get("Cookie")||"";if(raw.length>8192)return "";
 const values=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));
 return values.length===1&&HEX.test(values[0].slice(COOKIE.length+1))?values[0]:"";
};
async function bounded(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")||"")||!req.body||Number(req.headers.get("Content-Length"))>MAX)throw Error("body");
 const reader=req.body.getReader();let size=0,text="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX){await reader.cancel();throw Error("limit");}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}
 finally{reader.releaseLock();}
}
export async function sellerQaGateway({request:req,env}){
 const url=new URL(req.url),path=url.pathname.slice(ROOT.length);
 const get=["status","me","shop","products","categories","orders","sandbox-balance"].includes(path),post=["login","logout"].includes(path)||/^shops\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/drafts$/i.test(path)||/^products\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/submit-review$/i.test(path);
 if(url.origin!==ORIGIN||!url.pathname.startsWith(ROOT)||url.search||(!get&&!post))return err(404,"NOT_FOUND");
 if(req.method!==(get?"GET":"POST"))return err(405,"METHOD_NOT_ALLOWED");
 const origin=req.headers.get("Origin");
 if((origin&&origin!==ORIGIN)||(post&&origin!==ORIGIN)||req.headers.get("Sec-Fetch-Site")==="cross-site")return err(403,"FORBIDDEN");
 const fallback=()=>path==="status"?disabled():err(503,"UNAVAILABLE");
 if(!env?.VELNOX_SELLER_QA?.fetch)return fallback();
 const fwd=new Headers({Origin:ORIGIN,Accept:"application/json"});
 const ip=req.headers.get("CF-Connecting-IP");if(ip&&/^[0-9a-f:.]{3,45}$/i.test(ip))fwd.set("CF-Connecting-IP",ip);
 const c=path==="status"||path==="login"?"":readCookie(req);if(c)fwd.set("Cookie",c);
 let body;
 if(post){try{body=await bounded(req);fwd.set("Content-Type","application/json");}catch{return err(400,"VALIDATION_ERROR");}}
 try{
 const res=await env.VELNOX_SELLER_QA.fetch(new Request(ORIGIN+url.pathname,{method:req.method,headers:fwd,body,redirect:"manual"}));
 if(res.status>=300&&res.status<400)return fallback();
 const payload=await res.json();if(!payload||typeof payload!=="object")return fallback();
 if(!res.ok||payload.success!==true)return err(res.status>=400&&res.status<=599?res.status:503,typeof payload.error?.code==="string"&&/^[A-Z_]+$/.test(payload.error.code)?payload.error.code:"REQUEST_FAILED");
 const data=payload.data, out=new Headers(headers);
 if(path==="status")return new Response(JSON.stringify({success:true,data:{sellerLogin:data?.sellerLogin===true,serviceConfigured:data?.serviceConfigured===true}}),{headers:out});
 if(path==="login"||path==="logout"){
   const cookieLines=typeof res.headers.getSetCookie==="function"?res.headers.getSetCookie():[res.headers.get("Set-Cookie")];
   if(cookieLines.length!==1)return fallback();
   const raw=cookieLines[0]?.split(";")[0];
   if(path==="logout"?raw!==COOKIE+"=":!raw?.startsWith(COOKIE+"=")||!HEX.test(raw.slice(COOKIE.length+1)))return fallback();
   out.set("Set-Cookie",raw+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+(path==="logout"?0:900));
 }
 if(path==="me"||path==="login"){
   const u=data?.user;if(!u||u.role!=="seller"||u.sellerAccess!==true||typeof u.id!=="string"||typeof u.email!=="string"||typeof u.name!=="string")return fallback();
   return new Response(JSON.stringify({success:true,data:{user:{id:u.id,email:u.email,name:u.name,role:"seller",sellerAccess:true}}}),{status:res.status,headers:out});
 }
 if(path==="logout")return new Response(JSON.stringify({success:true,data:{}}),{headers:out});
 return new Response(JSON.stringify({success:true,data}),{status:res.status,headers:out});
 }catch{return fallback();}
}
