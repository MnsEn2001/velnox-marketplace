import {describe,it,expect} from "bun:test";
import {verifyTurnstileToken} from "../src/core/security/turnstile.js";
const origin="https://velshop.pages.dev";
const secret="not-a-real-secret-local-fixture";
const token="fixture-token";
const fake=(outcome:unknown,status=200)=>async (_url:any,_init:any)=>new Response(JSON.stringify(outcome),{status});
const success={success:true,hostname:"velshop.pages.dev",action:"password_login"};
describe("Turnstile Siteverify response binding (mock provider; no real challenge)",()=>{
 it("requires server-provided success, exact canonical hostname and action",async()=>{
  expect(await verifyTurnstileToken(token,secret,undefined,origin,"password_login",fake(success) as typeof fetch)).toBe(true);
  for(const outcome of [{...success,action:"email_signup_start"},{...success,hostname:"velseller.pages.dev"},{...success,success:false},{success:true,hostname:"velshop.pages.dev"}]){
   expect(await verifyTurnstileToken(token,secret,undefined,origin,"password_login",fake(outcome) as typeof fetch)).toBe(false);
  }
 });
 it("fails closed for invalid input, test key, untrusted origin or provider failure",async()=>{
  let calls=0;const never=async()=>{calls++;throw Error("unexpected");};
  expect(await verifyTurnstileToken("",secret,undefined,origin,"password_login",never as unknown as typeof fetch)).toBe(false);
  expect(await verifyTurnstileToken(token,"1x0000000000000000000000000000000AA",undefined,origin,"password_login",never as unknown as typeof fetch)).toBe(false);
  expect(await verifyTurnstileToken(token,secret,undefined,"https://attacker.example","password_login",never as unknown as typeof fetch)).toBe(false);
  expect(calls).toBe(0);
  expect(await verifyTurnstileToken(token,secret,undefined,origin,"password_login",fake(success,503) as typeof fetch)).toBe(false);
  expect(await verifyTurnstileToken(token,secret,undefined,origin,"password_login",never as unknown as typeof fetch)).toBe(false);
 });
});
