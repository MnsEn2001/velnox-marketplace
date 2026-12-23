// Only pre-generated random 256-bit synthetic QA credentials. Never human passwords.
import { timingSafeEqual } from "../../core/security/password.js";
const HEX32=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TOKEN=/^vqa1_[a-f0-9]{64}$/;
const TAG=/^\$vqa1-hmac-sha256\$([a-f0-9]{32})\$([a-f0-9]{64})$/;
const encode=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const decode=(hex:string)=>Uint8Array.from(hex.match(/../g)!,x=>parseInt(x,16));
const random=(n:number)=>encode(crypto.getRandomValues(new Uint8Array(n)));
async function digest(userId:string,salt:string,password:string,pepper:string){
 if(!HEX32.test(pepper))throw Error("Invalid machine key");
 const key=await crypto.subtle.importKey("raw",decode(pepper) as any,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("velseller-prelaunch-machine:v1:"+userId+":"+salt+":"+password)));
}
export async function generateSellerMachineCredential(userId:string,pepper:string){
 if(!UUID.test(userId))throw Error("Invalid account ID");
 const password="vqa1_"+random(32),salt=random(16);
 return {password,hash:"$vqa1-hmac-sha256$"+salt+"$"+encode(await digest(userId,salt,password,pepper))};
}
export async function verifySellerMachineCredential(userId:string,password:string,hash:string,pepper:string){
 const parsed=TAG.exec(hash),validId=UUID.test(userId),validToken=TOKEN.test(password);
 const actual=await digest(validId?userId:"00000000-0000-0000-0000-000000000000",parsed?.[1]??"0".repeat(32),validToken?password:"vqa1_"+"0".repeat(64),pepper);
 const matches=timingSafeEqual(actual,decode(parsed?.[2]??"0".repeat(64)));
 return !!parsed&&validId&&validToken&&matches;
}
