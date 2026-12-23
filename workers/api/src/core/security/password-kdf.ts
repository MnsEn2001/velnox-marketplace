import type {Bindings} from "../../types.js";
import {hashPassword,verifyPassword,generateSecureToken} from "./password.js";
import {identityUnavailable,isLocalIdentity} from "./identity-policy.js";
export interface PasswordHasher {
  hashPassword(password:string):Promise<string>;
  verifyPassword(password:string,hash:string):Promise<boolean>;
}
export const nativePasswordHasher:PasswordHasher={hashPassword,verifyPassword};
const unavailable=()=>identityUnavailable();
const KDF_HEX=/^[0-9a-f]{64}$/i;
const PASSWORD_HASH=/^\$pbkdf2-sha256\$i=600000\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
function neonKdfConfig(env:Bindings){
 if(env.AUTH_PASSWORD_KDF_MODE!=="neon-node"||!env.AUTH_PASSWORD_KDF_URL||!env.AUTH_PASSWORD_KDF_BRANCH||!/^br-[a-z0-9-]+$/.test(env.AUTH_PASSWORD_KDF_BRANCH))return null;
 const secret=env.AUTH_PASSWORD_KDF_SECRET;
 if(!secret||!KDF_HEX.test(secret)||[env.JWT_SECRET,env.AUTH_RATE_LIMIT_KEY,env.TURNSTILE_SECRET_KEY].includes(secret))return null;
 try{
   const url=new URL(env.AUTH_PASSWORD_KDF_URL);
   // Exact deployment origin: the branch and dedicated function slug must
   // match config, no redirect/custom path/credentials or other region.
   const prefix=env.AUTH_PASSWORD_KDF_BRANCH+"-velnoxkdf.compute.";
   const suffix=".ap-southeast-1.aws.neon.tech";
   const cell=url.hostname.slice(prefix.length,-suffix.length);
   if(url.protocol!=="https:"||url.username||url.password||url.port||url.pathname!=="/"||url.search||url.hash||
      !url.hostname.startsWith(prefix)||!url.hostname.endsWith(suffix)||!/^c-[0-9]+$/.test(cell))return null;
   return {url:url.origin+"/",secret};
 }catch{return null;}
}
/** Version-specific release attestation: only set after isolated hosted 600k
 * known-answer and CPU/resource tests. Never use local Miniflare as proof. */
export function passwordKdfReady(env?:Bindings){
 if(isLocalIdentity(env))return true;
 return !!env&&env.AUTH_PASSWORD_KDF_RUNTIME_VERIFIED==="1"&&(
   env.AUTH_PASSWORD_KDF_MODE==="native"||neonKdfConfig(env)!==null
 );
}
export function requirePasswordKdf(env?:Bindings){if(!passwordKdfReady(env))throw unavailable();}
function asHex(buffer:ArrayBuffer){return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,"0")).join("");}
function secretBytes(hex:string){return Uint8Array.from(hex.match(/../g)!,s=>parseInt(s,16));}
export function passwordHasher(env?:Bindings,transport=fetch):PasswordHasher{
 const operation=async(operation:"hash"|"verify",password:string,storedHash?:string):Promise<any>=>{
   requirePasswordKdf(env);
   if(!env||isLocalIdentity(env)||env.AUTH_PASSWORD_KDF_MODE==="native"){
     try{return operation==="hash"?await hashPassword(password):await verifyPassword(password,storedHash!);}
     catch{throw unavailable();}
   }
   const cfg=neonKdfConfig(env);
   if(!cfg)throw unavailable();
   const body=JSON.stringify({operation,password,...(operation==="verify"?{storedHash}:{})});
   const stamp=String(Date.now()),nonce=generateSecureToken(16);
   const encoding=new TextEncoder();
   try{
     const key=await crypto.subtle.importKey("raw",secretBytes(cfg.secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
     const signature=asHex(await crypto.subtle.sign("HMAC",key,encoding.encode(stamp+"\n"+nonce+"\n"+body)));
     const response=await transport(cfg.url,{method:"POST",body,redirect:"error",signal:AbortSignal.timeout(8000),headers:{
       "content-type":"application/json","x-velnox-kdf-ts":stamp,"x-velnox-kdf-nonce":nonce,"x-velnox-kdf-sig":signature
     }});
     if(!response.ok)throw unavailable();
     const value=await response.json() as any;
     if(value?.ok!==true)throw unavailable();
     if(operation==="hash"&&typeof value.hash==="string"&&PASSWORD_HASH.test(value.hash))return value.hash;
     if(operation==="verify"&&typeof value.match==="boolean")return value.match;
     throw unavailable();
   }catch{throw unavailable();}
 };
 return {hashPassword:password=>operation("hash",password),verifyPassword:(password,hash)=>operation("verify",password,hash)};
}
