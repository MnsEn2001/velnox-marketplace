import {describe,test,expect} from "bun:test";
import {createHmac} from "node:crypto";
import {encryptStaffTotpSeed,decryptStaffTotpSeed,decryptPrimaryStaffTotpSeed,staffTotpCode,matchStaffTotpCounter} from "../src/modules/staff-auth/totp.js";
const seed=new TextEncoder().encode("12345678901234567890123456789012"),id="aabbccdd-aabb-4abb-8abb-aabbccddeeff",key="ab".repeat(32),counter=123456789;
const independent=(algorithm:string,step:number)=>{const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(step));const mac=createHmac(algorithm,seed).update(b).digest();return String((mac.readUInt32BE(mac[mac.length-1]!&15)&0x7fffffff)%1000000).padStart(6,"0");};
describe("primary staff TOTP algorithm binding",()=>{
 test("standard SHA1 and legacy SHA256 match independent HMAC",async()=>{
  for(const [web,node] of [["SHA-1","sha1"],["SHA-256","sha256"]] as const){
   const code=independent(node,counter);
   expect(await staffTotpCode(seed,counter,6,web)).toBe(code);
   expect(await matchStaffTotpCounter(seed,code,counter*30000,-1,web)).toBe(counter);
   expect(await matchStaffTotpCounter(seed,code,counter*30000,counter,web)).toBeNull();
  }
 });
 test("authenticator algorithm is bound to AEAD and not guessed from code",async()=>{
  const legacy=await encryptStaffTotpSeed(seed,id,key);
  const current=await encryptStaffTotpSeed(seed,id,key,"SHA-1");
  expect(await decryptPrimaryStaffTotpSeed(legacy,id,key)).toEqual({seed,algorithm:"SHA-256"});
  expect(await decryptPrimaryStaffTotpSeed(current,id,key)).toEqual({seed,algorithm:"SHA-1"});
  await expect(decryptStaffTotpSeed(current,id,key)).rejects.toThrow();
  await expect(decryptStaffTotpSeed(legacy,id,key,"SHA-1")).rejects.toThrow();
  await expect(decryptPrimaryStaffTotpSeed(current,crypto.randomUUID(),key)).rejects.toThrow();
  const wrongCode=independent("sha256",counter);
  expect([-1,0,1].map(n=>independent("sha1",counter+n))).not.toContain(wrongCode);
  expect(await matchStaffTotpCounter(seed,wrongCode,counter*30000,-1,"SHA-1")).toBeNull();
 });
});
