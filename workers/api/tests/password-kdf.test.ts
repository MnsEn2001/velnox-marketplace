import {test,expect} from "bun:test";
import {passwordHasher,passwordKdfReady,requirePasswordKdf} from "../src/core/security/password-kdf.js";
import {hashPassword,verifyPassword} from "../src/core/security/password.js";
import type {Bindings} from "../src/types.js";
// Node Function JS has its own Node24 test suite; no external requests.
import {createKdfHandler} from "../../../services/password-kdf-neon/index.mjs";
const secret="c".repeat(64);
const env:Bindings={ENVIRONMENT:"qa",AUTH_PASSWORD_KDF_MODE:"neon-node",AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"1",AUTH_PASSWORD_KDF_BRANCH:"br-local-qa",AUTH_PASSWORD_KDF_URL:"https://br-local-qa-velnoxkdf.compute.c-5.ap-southeast-1.aws.neon.tech/",AUTH_PASSWORD_KDF_SECRET:secret};
test("remote Node KDF preserves existing 600k hash, fresh hash, never sends when unverified",async()=>{
 const handler=createKdfHandler(secret);
 let calls=0;
 const transport=(async(input:RequestInfo|URL,init?:RequestInit)=>{calls++;expect(String(input)).toBe(env.AUTH_PASSWORD_KDF_URL!);expect(init?.redirect).toBe("error");return handler.fetch(new Request(input,init));}) as typeof fetch;
 const password="Fixture-only customer password";
 const candidate=passwordHasher(env,transport);
 const existing=await hashPassword(password);
 expect(await candidate.verifyPassword(password,existing)).toBe(true);
 expect(await candidate.verifyPassword("fixture-only wrong password",existing)).toBe(false);
 expect(await verifyPassword(password,await candidate.hashPassword(password))).toBe(true);
 expect(calls).toBe(3);
 await expect(passwordHasher({...env,AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"0"},transport).hashPassword(password)).rejects.toMatchObject({status:503});
 expect(calls).toBe(3);
});
test("KDF configuration fails closed for other host, branch, secret, and malformed response",async()=>{
 for(const e of [{...env,AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"0"},{...env,AUTH_PASSWORD_KDF_URL:"https://evil.invalid/"},{...env,AUTH_PASSWORD_KDF_URL:env.AUTH_PASSWORD_KDF_URL+"?x=1"},{...env,AUTH_PASSWORD_KDF_BRANCH:"br-other"},{...env,JWT_SECRET:secret},{...env,AUTH_PASSWORD_KDF_SECRET:"tiny"}]){
  expect(passwordKdfReady(e)).toBe(false);
  expect(()=>requirePasswordKdf(e)).toThrow();
 }
 const bad=(async()=>Response.json({ok:true,hash:"weak"})) as unknown as typeof fetch;
 await expect(passwordHasher(env,bad).hashPassword("fixture password for QA")).rejects.toMatchObject({status:503});
});
test("runtime fetch is called with global receiver, deadline signal, and real signed body",async()=>{
 const previous=globalThis.fetch, handler=createKdfHandler(secret);
 try {
  globalThis.fetch=(async function(this:unknown,input:RequestInfo|URL,init?:RequestInit){
   expect(this).toBe(globalThis);expect(init?.signal).toBeInstanceOf(AbortSignal);
   return handler.fetch(new Request(input,init));
  }) as typeof fetch;
  const p=passwordHasher(env);
  const h=await p.hashPassword("Test1234");
  expect(await p.verifyPassword("Test1234",h)).toBe(true);
 }finally{globalThis.fetch=previous;}
});
