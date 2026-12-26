import { timingSafeEqual } from "../../core/security/password.js";
const fromHex=(str:string)=>new Uint8Array(str.match(/../g)!.map(s=>parseInt(s,16)));
const toHex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validStaffKey=(key:unknown):key is string=>typeof key==="string"&&/^[0-9a-f]{64}$/.test(key);
export type StaffTotpAlgorithm="SHA-256"|"SHA-1";
const aad=(id:string,algorithm:StaffTotpAlgorithm="SHA-256")=>new TextEncoder().encode("velcenter-staff-totp:v1:"+id.toLowerCase()+(algorithm==="SHA-1"?":sha1":""));
const validAlgorithm=(algorithm:unknown):algorithm is StaffTotpAlgorithm=>algorithm==="SHA-256"||algorithm==="SHA-1";
async function encryptionKey(key:string){
 if(!validStaffKey(key))throw Error("Invalid staff encryption key.");
 return crypto.subtle.importKey("raw",fromHex(key),{name:"AES-GCM"},false,["encrypt","decrypt"]);
}
// Provisioning primitive used only by the authorized one-time enrollment flow or offline operator.
export async function encryptStaffTotpSeed(seed:Uint8Array,id:string,key:string,algorithm:StaffTotpAlgorithm="SHA-256"):Promise<string>{
 if(seed.length!==32||!uuid.test(id)||!validAlgorithm(algorithm))throw Error("Invalid staff seed or user.");
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(id,algorithm)},await encryptionKey(key),seed as Uint8Array<ArrayBuffer>);
 return "v1:"+toHex(iv)+":"+toHex(new Uint8Array(cipher));
}
export async function decryptStaffTotpSeed(box:string,id:string,key:string,algorithm:StaffTotpAlgorithm="SHA-256"):Promise<Uint8Array>{
 if(!/^v1:[0-9a-f]{24}:[0-9a-f]{96}$/.test(box)||!uuid.test(id)||!validAlgorithm(algorithm))throw Error("Invalid staff seed box.");
 const [,iv,cipher]=box.split(":");
 const seed=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromHex(iv!),additionalData:aad(id,algorithm)},await encryptionKey(key),fromHex(cipher!));
 return new Uint8Array(seed);
}
// The authenticated AES-GCM context binds the algorithm to the credential.
// Legacy SHA-256 boxes retain their exact context and format; new SHA-1 boxes
// use a domain-separated context, so login never guesses based on the OTP.
export async function decryptPrimaryStaffTotpSeed(box:string,id:string,key:string):Promise<{seed:Uint8Array;algorithm:StaffTotpAlgorithm}>{
 try{return {seed:await decryptStaffTotpSeed(box,id,key,"SHA-256"),algorithm:"SHA-256"};}
 catch{return {seed:await decryptStaffTotpSeed(box,id,key,"SHA-1"),algorithm:"SHA-1"};}
}
// RFC 6238: 30 seconds, 6 digits. SHA-1 is standard app compatibility.
export async function staffTotpCode(seed:Uint8Array,counter:number,digits=6,algorithm:StaffTotpAlgorithm="SHA-256"):Promise<string>{
 if(seed.length!==32||!Number.isSafeInteger(counter)||counter<0||![6,8].includes(digits)||!validAlgorithm(algorithm))throw Error("Invalid staff TOTP parameters.");
 const key=await crypto.subtle.importKey("raw",seed as Uint8Array<ArrayBuffer>,{name:"HMAC",hash:algorithm},false,["sign"]);
 const message=new Uint8Array(8);
 new DataView(message.buffer).setBigUint64(0,BigInt(counter));
 const digest=new Uint8Array(await crypto.subtle.sign("HMAC",key,message));
 const offset=digest[digest.length-1]!&15;
 const value=new DataView(digest.buffer).getUint32(offset)&0x7fffffff;
 return String(value%10**digits).padStart(digits,"0");
}
export async function matchStaffTotpCounter(seed:Uint8Array,code:string,nowMs:number,lastCounter:number,algorithm:StaffTotpAlgorithm="SHA-256"):Promise<number|null>{
 if(!/^\d{6}$/.test(code))return null;
 const counter=Math.floor(nowMs/30_000);
 const enc=new TextEncoder();
 let accepted:number|null=null;
 // Evaluate every counter rather than returning early on a match; only unused counters qualify.
 for(const test of [counter-1,counter,counter+1]){
   if(test<0)continue;
   const same=timingSafeEqual(enc.encode(await staffTotpCode(seed,test,6,algorithm)),enc.encode(code));
   if(same&&test>lastCounter)accepted=test;
 }
 return accepted;
}
