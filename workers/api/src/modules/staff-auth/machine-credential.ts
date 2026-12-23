/**
 * Prelaunch-only authentication for operator-generated 256-bit machine credentials.
 * This is NOT a password KDF, never used for user-chosen passwords or marketplace
 * identities. Keep behind an explicit QA marker, exact synthetic account allowlist,
 * separate secret key, and existing TOTP authentication. Do not use at public launch.
 */
const FORMAT=/^vqa1_[0-9a-f]{64}$/;
const KEY=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH=/^\$center-qa-hmac-sha256\$v=1\$([0-9a-f]{32})\$([0-9a-f]{64})$/;
export const MACHINE_HASH_SQL_PREFIX="$center-qa-hmac-sha256$v=1$%";
const DUMMY_ID="00000000-0000-0000-0000-000000000000";
const DUMMY_VALUE="vqa1_"+"0".repeat(64);
const DUMMY_SALT="0".repeat(32);
const DUMMY_TAG="0".repeat(64);
const encoder=new TextEncoder();
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const bytes=(str:string)=>new Uint8Array(str.match(/../g)!.map(s=>Number.parseInt(s,16)));
async function hmac(key:string,usage:"sign"|"verify"){
 if(!KEY.test(key))throw new Error("Machine credential key invalid.");
 return crypto.subtle.importKey("raw",bytes(key),{name:"HMAC",hash:"SHA-256"},false,[usage]);
}
const message=(id:string,salt:string,value:string)=>encoder.encode("velcenter-prelaunch-machine:v1:"+id.toLowerCase()+":"+salt+":"+value);
export const isMachineCredential=(s:unknown):s is string=>typeof s==="string"&&FORMAT.test(s);
/** Operator/offline provisioning only; never accepts chosen low-entropy input from browser. */
export async function generateCenterMachineCredential(id:string,key:string){
 if(!UUID.test(id))throw new Error("Invalid staff id.");
 const credential="vqa1_"+hex(crypto.getRandomValues(new Uint8Array(32)));
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
 const tag=hex(new Uint8Array(await crypto.subtle.sign("HMAC",await hmac(key,"sign"),message(id,salt,credential))));
 return {credential,storedHash:"$center-qa-hmac-sha256$v=1$"+salt+"$"+tag};
}
/** Constant-time provider HMAC check; dummy operation for absent/malformed rows and inputs. */
export async function verifyCenterMachineCredential(id:string|undefined,value:string,storedHash:string|undefined,key:string){
 const match=HASH.exec(storedHash??"");
 const shape=!!id&&UUID.test(id)&&FORMAT.test(value)&&!!match;
 const input=shape?message(id!,match![1]!,value):message(DUMMY_ID,DUMMY_SALT,DUMMY_VALUE);
 const tag=shape?match![2]!:DUMMY_TAG;
 const ok=await crypto.subtle.verify("HMAC",await hmac(key,"verify"),bytes(tag),input);
 return shape&&ok;
}
