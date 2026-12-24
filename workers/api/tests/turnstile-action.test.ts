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

import {verifyTurnstileDetailed} from "../src/core/security/turnstile.js";
describe("detailed Siteverify diagnosis and one-time retry",()=>{
 it("classifies expired, invalid secret, invalid response, wrong action and hostname without leaking payload",async()=>{
  for(const [result,reason] of [
    [{success:false,"error-codes":["timeout-or-duplicate"]},"expired_or_duplicate"],
    [{success:false,"error-codes":["invalid-input-secret"]},"configuration"],
    [{success:false,"error-codes":["invalid-input-response"]},"invalid_token"],
    [{...success,hostname:"velseller.pages.dev"},"hostname_mismatch"],
    [{...success,action:"mobile_password_register"},"action_mismatch"],
  ] as const){
    let calls=0;const provider=async()=>{calls++;return Response.json(result);};
    expect(await verifyTurnstileDetailed(token,secret,undefined,origin,"password_login",provider as unknown as typeof fetch)).toEqual({ok:false,reason});
    expect(calls).toBe(1);
  }
 });
 it("uses one idempotency key for a bounded transient retry; no remoteip if unspecified",async()=>{
  const keys:string[]=[];let calls=0;
  const provider=async(_url:unknown,init:RequestInit)=>{
    calls++;const body=init.body as URLSearchParams;
    expect(body.has("remoteip")).toBe(false);
    expect(body.get("response")).toBe(token);
    keys.push(body.get("idempotency_key")!);
    if(calls===1)return Response.json({success:false,"error-codes":["internal-error"]});
    return Response.json(success);
  };
  expect(await verifyTurnstileDetailed(token,secret,undefined,origin,"password_login",provider as unknown as typeof fetch)).toEqual({ok:true});
  expect(calls).toBe(2);expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);expect(keys[1]).toBe(keys[0]);
 });
});
