// A first-party, nondeployed Neon Functions candidate. No database imports,
// secrets, email delivery, session mutation or user data access whatsoever.
import { createHmac, pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(pbkdf2);
const ITER = 600000;
const HASH_RE = /^\$pbkdf2-sha256\$i=(\d{1,7})\$([0-9a-f]{32})\$([0-9a-f]{64})$/i;
const bytes = 4096;
const json = (data,status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const deny = () => json({ok:false},403);
const invalid = () => json({ok:false},400);
const unavailable = () => json({ok:false},503);
const secretValid = key => typeof key==="string" && /^[0-9a-f]{64}$/i.test(key);
const secureEqual = (left,right) => left.length===right.length && timingSafeEqual(left,right);
async function boundedBody(request){
  if(!request.body||Number(request.headers.get("content-length"))>bytes)throw Error("size");
  const reader=request.body.getReader();const chunks=[];let length=0;
  try{
    for (;;) {const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>bytes){await reader.cancel();throw Error("size");}chunks.push(value);}
    return Buffer.concat(chunks,length).toString("utf8");
  }finally{reader.releaseLock();}
}
export function createKdfHandler(secret,now=()=>Date.now()){
  let inflight=0;
  // Defense in depth against exact replay within the signed 25-second window.
  // This cache is per isolate, not a distributed replay claim. TLS and a
  // dedicated 256-bit HMAC secret remain the authentication boundary.
  const seen=new Map();
  return {async fetch(request){
    if(!secretValid(secret))return unavailable();
    const url=new URL(request.url);
    if(url.pathname!=="/"||url.search||request.method!=="POST")return json({ok:false},405);
    const stamp=request.headers.get("x-velnox-kdf-ts")||"",nonce=request.headers.get("x-velnox-kdf-nonce")||"",signature=request.headers.get("x-velnox-kdf-sig")||"";
    if(!/^\d{13}$/.test(stamp)||Math.abs(now()-Number(stamp))>25000||!/^[0-9a-f]{32}$/.test(nonce)||!/^[0-9a-f]{64}$/.test(signature))return deny();
    if(request.headers.get("content-type")!=="application/json")return invalid();
    let body;
    try{body=await boundedBody(request);}catch{return invalid();}
    const expected=createHmac("sha256",Buffer.from(secret,"hex")).update(stamp+"\n"+nonce+"\n"+body,"utf8").digest();
    if(!secureEqual(expected,Buffer.from(signature,"hex")))return deny();
    for(const [id,expires] of seen)if(expires<now())seen.delete(id);
    if(seen.has(nonce))return deny();
    if(seen.size>=10000||inflight>=2)return unavailable();
    seen.set(nonce,Number(stamp)+25000);
    let input;
    try{input=JSON.parse(body);}catch{return invalid();}
    if(!input||typeof input!=="object"||Array.isArray(input))return invalid();
    const op=input.operation;
    const allowed=op==="hash"?["operation","password"]:op==="verify"?["operation","password","storedHash"]:[];
    if(!allowed.length||Object.keys(input).some(k=>!allowed.includes(k))||typeof input.password!=="string"||!input.password||input.password.length>128||Buffer.byteLength(input.password)>512)return invalid();
    inflight++;
    try{
      if(op==="hash"){
        if(input.password.length<15)return invalid();
        const salt=randomBytes(16),hash=await derive(input.password,salt,ITER,32,"sha256");
        return json({ok:true,hash:`$pbkdf2-sha256$i=${ITER}$${salt.toString("hex")}$${hash.toString("hex")}`});
      }
      const parts=typeof input.storedHash==="string"?HASH_RE.exec(input.storedHash):null;
      const iterations=parts?Number(parts[1]):0;
      if(!parts||iterations<10000||iterations>ITER)return json({ok:true,match:false});
      const hash=await derive(input.password,Buffer.from(parts[2],"hex"),iterations,32,"sha256");
      return json({ok:true,match:secureEqual(hash,Buffer.from(parts[3],"hex"))});
    }catch{return unavailable();}
    finally{inflight--;}
  }};
}
let handler;
export default {fetch(request){handler??=createKdfHandler(process.env.VELNOX_KDF_SHARED_SECRET);return handler.fetch(request);}};
