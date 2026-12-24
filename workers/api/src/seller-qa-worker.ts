// Dedicated private Worker entry; never mount this on the public legacy router.
import { z } from "@velnox/validation";
import { createNeonClient, type IDatabaseClient } from "./core/database/db-client.js";
import { generateSecureToken, hashToken, verifyPassword } from "./core/security/password.js";
import { verifyTurnstileToken } from "./core/security/turnstile.js";
import { verifySellerMachineCredential } from "./modules/sellers/seller-qa-machine-credential.js";
import { sellerDraftSchema } from "./modules/sellers/seller-draft.js";

const ORIGIN="https://velseller.pages.dev", COOKIE="__Host-velseller_qa", MAX=16*1024;
const HEX=/^[a-f0-9]{64}$/;
const LOGIN=z.object({email:z.string().trim().toLowerCase().email().max(254),password:z.string().min(15).max(128),turnstileToken:z.string().min(1).max(2048)}).strict();
const dummyHash="$pbkdf2-sha256$i=600000$"+"00".repeat(16)+"$"+"00".repeat(32);
const root="/api/seller-qa/";
type CoreBindings={ENVIRONMENT?:string;SELLER_QA_ENABLED?:string;DATABASE_URL?:string;SELLER_QA_DB_MARKER?:string;SELLER_QA_RATE_KEY?:string;SELLER_TURNSTILE_SECRET_KEY?:string};
type Bindings=CoreBindings & {SELLER_QA_MACHINE_CREDENTIALS?:string;SELLER_QA_PASSWORD_KEY?:string};
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply=(status:number,data:unknown,cookie?:string)=>new Response(JSON.stringify(data),{status,headers:{...headers,...(cookie?{"Set-Cookie":cookie}:{})}});
const ok=(data:unknown,cookie?:string,status=200)=>reply(status,{success:true,data},cookie);
const err=(status:number,code:string,message:string)=>reply(status,{success:false,error:{code,message}});
const unavailable=()=>err(503,"UNAVAILABLE","Seller pilot is not configured.");
const denied=()=>err(401,"UNAUTHORIZED","Invalid seller credentials or unavailable session.");
const cookie=(token:string,age=900)=>`${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`;
function readCookie(req:Request){
  const raw=req.headers.get("Cookie")||"";
  if(raw.length>8192)return "";
  const values=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));
  return values.length===1&&HEX.test(values[0]!.slice(COOKIE.length+1))?values[0]!.slice(COOKIE.length+1):"";
}
async function body(req:Request){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")||""))throw new Error("body");
  if(Number(req.headers.get("Content-Length"))>MAX||!req.body)throw new Error("body");
  const reader=req.body.getReader();const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});let size=0,text="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX){await reader.cancel();throw Error("limit");}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();return JSON.parse(text);}
  finally{reader.releaseLock();}
}
async function hmac(key:string, input:string){
 const bytes=new TextEncoder();const k=await crypto.subtle.importKey("raw",bytes.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return [...new Uint8Array(await crypto.subtle.sign("HMAC",k,bytes.encode(input)))].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function enabled(env:Bindings):env is Required<CoreBindings> & Bindings{
 const mode=env.SELLER_QA_MACHINE_CREDENTIALS,key=env.SELLER_QA_PASSWORD_KEY;
 return (mode===undefined||mode==="0"||(mode==="1"&&!!key&&HEX.test(key)&&key!==env.SELLER_QA_DB_MARKER&&key!==env.SELLER_QA_RATE_KEY&&key!==env.SELLER_TURNSTILE_SECRET_KEY))&&env.ENVIRONMENT==="qa"&&env.SELLER_QA_ENABLED==="1"&&!!env.DATABASE_URL&&
 !!env.SELLER_QA_DB_MARKER&&HEX.test(env.SELLER_QA_DB_MARKER)&&!!env.SELLER_QA_RATE_KEY&&
 env.SELLER_QA_RATE_KEY.length>=32&&env.SELLER_QA_RATE_KEY!==env.SELLER_QA_DB_MARKER&&
 !!env.SELLER_TURNSTILE_SECRET_KEY&&!/^[123]x0000/.test(env.SELLER_TURNSTILE_SECRET_KEY);
}
export function makeSellerQaWorker(makeDb:(env:Bindings)=>IDatabaseClient=e=>createNeonClient(e.DATABASE_URL!,"qa"),verify=verifyTurnstileToken){
 return {async fetch(req:Request,env:Bindings):Promise<Response>{
  const url=new URL(req.url),path=url.pathname.slice(root.length);
  const draft=path.match(/^shops\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/drafts$/i);
  const submit=path.match(/^products\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/submit-review$/i);
  const get=["status","me","shop","products","categories","orders","sandbox-balance"].includes(path),post=["login","logout"].includes(path)||!!draft||!!submit;
  if(url.origin!==ORIGIN||!url.pathname.startsWith(root)||url.search||(!get&&!post))return err(404,"NOT_FOUND","Not found.");
  if(req.method!==(get?"GET":"POST"))return err(405,"METHOD_NOT_ALLOWED","Method not allowed.");
  if(req.headers.get("Origin")!==ORIGIN||req.headers.get("Sec-Fetch-Site")==="cross-site")return err(403,"FORBIDDEN","Origin is not allowed.");
  const status=()=>ok({sellerLogin:false,serviceConfigured:false});
  if(!enabled(env))return path==="status"?status():unavailable();
  try{
    const db=makeDb(env),marker=env.SELLER_QA_DB_MARKER;
    const machine=env.SELLER_QA_MACHINE_CREDENTIALS==="1";
    const ready=(await db.query<{ready:boolean}>(machine?"SELECT velnox_seller_qa.ready_machine($1) AS ready":"SELECT velnox_seller_qa.ready($1) AS ready",[marker])).rows[0]?.ready===true;
    if(path==="status")return ok({sellerLogin:ready,serviceConfigured:ready});
    if(!ready)return unavailable();
    if(path==="login"){
      let input;try{input=LOGIN.safeParse(await body(req));}catch{return err(400,"VALIDATION_ERROR","Invalid sign-in.");}
      const ip=req.headers.get("CF-Connecting-IP");
      if(!input.success||!ip||!/^[0-9a-f:.]{3,45}$/i.test(ip))return err(400,"VALIDATION_ERROR","Invalid sign-in.");
      const {email,password,turnstileToken}=input.data;
      const [ih,eh]=await Promise.all([hmac(env.SELLER_QA_RATE_KEY,"ip:"+ip),hmac(env.SELLER_QA_RATE_KEY,"email:"+email)]);
      if((await db.query<{ok:boolean}>("SELECT velnox_seller_qa.rate($1,$2,$3) AS ok",[marker,ih,eh])).rows[0]?.ok!==true)return err(429,"RATE_LIMITED","Too many sign-in attempts.");
      if(!await verify(turnstileToken,env.SELLER_TURNSTILE_SECRET_KEY,ip,ORIGIN,"password_login"))return err(403,"FORBIDDEN","Human verification failed.");
      const rec=(await db.query<{user_id:string;password_hash:string;credential_version:number}>(machine?"SELECT * FROM velnox_seller_qa.login_candidate_machine($1,$2)":"SELECT * FROM velnox_seller_qa.login_candidate($1,$2)",[marker,email])).rows[0];
      const regular=!!rec&&/^\$pbkdf2-sha256\$i=600000\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(rec.password_hash);
      const good=machine?await verifySellerMachineCredential(rec?.user_id??"",password,rec?.password_hash??"",env.SELLER_QA_PASSWORD_KEY!):await verifyPassword(password,regular?rec.password_hash:dummyHash)&&regular;
      if(!rec||!good)return denied();
      const token=generateSecureToken(),hash=await hashToken(token);
      if((await db.query<{ok:boolean}>("SELECT velnox_seller_qa.issue($1,$2,$3,$4) AS ok",[marker,rec.user_id,rec.credential_version,hash])).rows[0]?.ok!==true)return denied();
      const user=(await db.query<{data:unknown}>("SELECT velnox_seller_qa.me($1,$2) AS data",[marker,hash])).rows[0]?.data;
      return user?ok({user},cookie(token)):denied();
    }
    if(path==="logout"){
      try{const raw=await body(req);if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length)throw Error("body");}catch{return err(400,"VALIDATION_ERROR","Invalid logout.");}
      const token=readCookie(req);
      if(token)await db.query("SELECT velnox_seller_qa.logout($1,$2)",[marker,await hashToken(token)]);
      return ok({},cookie("",0));
    }
    const token=readCookie(req);if(!token)return denied();
    const hash=await hashToken(token);
    const data=(await db.query<{data:unknown}>("SELECT velnox_seller_qa.me($1,$2) AS data",[marker,hash])).rows[0]?.data;
    if(!data)return denied();
    if(path==="me")return ok({user:data});
    if(path==="shop"||path==="products"||path==="categories"||path==="orders"||path==="sandbox-balance"){
      // Route is an exact enumerated constant, not browser-controlled SQL.
      const sql=path==="shop"?"SELECT velnox_seller_qa.shop($1,$2) AS data":path==="products"?"SELECT velnox_seller_qa.products($1,$2) AS data":path==="categories"?"SELECT velnox_seller_qa.categories($1,$2) AS data":path==="orders"?"SELECT velnox_seller_qa.orders($1,$2) AS data":"SELECT velnox_seller_qa.sandbox_balance($1,$2) AS data";
      const result=(await db.query<{data:unknown}>(sql,[marker,hash])).rows[0]?.data;
      return result===null||result===undefined?denied():ok(result);
    }
    if(submit){
      try{const raw=await body(req);if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length)throw Error("body");}
      catch{return err(400,"VALIDATION_ERROR","Expected an empty submission object.");}
      const result=(await db.query<{data:unknown}>("SELECT velnox_seller_qa.submit_review($1,$2,$3) AS data",[marker,hash,submit[1]])).rows[0]?.data;
      return result?ok(result):err(403,"FORBIDDEN","Product is not an eligible draft for this seller.");
    }
    if(draft){
      let input;try{input=sellerDraftSchema.safeParse(await body(req));}catch{return err(400,"VALIDATION_ERROR","Invalid draft.");}
      if(!input.success)return err(400,"VALIDATION_ERROR","Invalid draft.");
      const d=input.data;
      const result=(await db.query<{data:unknown}>("SELECT velnox_seller_qa.draft($1,$2,$3,$4,$5,$6,$7,$8,$9) AS data",[marker,hash,draft[1],d.categoryId,d.name,d.description,d.priceBaht*100,d.originalPriceBaht===undefined?null:d.originalPriceBaht*100,d.totalQuantity])).rows[0]?.data;
      return result?ok(result,undefined,201):err(403,"FORBIDDEN","Shop or category is not eligible for this draft.");
    }
    return err(404,"NOT_FOUND","Not found.");
  }catch{return path==="status"?status():unavailable();}
 }};
}
export default makeSellerQaWorker();
