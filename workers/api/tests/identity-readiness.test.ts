import { describe, expect, it } from "bun:test";
import {qaWebPasswordChallengeRequired} from "../src/modules/identity/qa-database.js";
import {identityReadiness} from "../src/modules/identity/readiness.js";
const origin="https://velshop.pages.dev";
const env={ENVIRONMENT:"production",JWT_SECRET:"fake-jwt-key-for-local-test-only-32characters",AUTH_RATE_LIMIT_KEY:"separate-local-rate-limit-fixture-32characters",AUTH_PASSWORD_ENABLED:"1",AUTH_PASSWORD_KDF_MODE:"native" as const,AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"1",TURNSTILE_SECRET_KEY:"local-fixture-unused",DATABASE_URL:"postgresql://local-fixture.invalid/db"};
describe("identity release status with injected permission probe",()=>{
 it("does not call DB when disabled, missing keys, or wrong portal",async()=>{
  let calls=0;const probe=async()=>{calls++;return {login:true,signup:true};};
  for(const e of [{...env,AUTH_PASSWORD_ENABLED:"0"},{...env,TURNSTILE_SECRET_KEY:undefined},{...env,AUTH_RATE_LIMIT_KEY:env.JWT_SECRET}])expect((await identityReadiness(e,origin,probe)).passwordLogin).toBe(false);
  expect((await identityReadiness(env,"https://velcenter.pages.dev",probe)).passwordLogin).toBe(false);expect(calls).toBe(0);
 });
 it("reports only permission-tested capabilities, and requires separate approved sending flag",async()=>{
  const probe=async()=>({login:true,signup:true});
  expect((await identityReadiness(env,origin,probe)).passwordLogin).toBe(true);
  expect((await identityReadiness({...env,AUTH_PASSWORD_KDF_RUNTIME_VERIFIED:"0"},origin,probe)).passwordLogin).toBe(false);
  expect((await identityReadiness(env,origin,probe)).verifiedSignup).toBe(false);
  const email={AUTH_EMAIL_SIGNUP_ENABLED:"1",AUTH_EMAIL_FROM:"verify@example.invalid",AUTH_EMAIL:{async send(){throw Error("no delivery in tests");}}};
  expect((await identityReadiness({...env,...email},origin,probe)).verifiedSignup).toBe(true);
  expect((await identityReadiness({...env,...email},origin,async()=>({login:true,signup:false}))).verifiedSignup).toBe(false);
  expect((await identityReadiness(env,origin,async()=>{throw Error("db offline");})).passwordLogin).toBe(false);
 });
});

it("password-only signup is buyer QA-only, disables mail and requires an explicit isolated marker",async()=>{
 const qa={...env,ENVIRONMENT:"qa",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_EMAIL:"qa@example.invalid",AUTH_QA_DB_MARKER:"a".repeat(64)};
 const probe=async()=>({login:true,signup:true});
 expect((await identityReadiness(qa,origin,probe)).qaPasswordSignup).toBe(true);
 expect((await identityReadiness(qa,origin,probe)).qaPasswordTurnstileRequired).toBe(true);
 const opt={...qa,BUYER_QA_WEB_TURNSTILE_REQUIRED:"0"};
 expect((await identityReadiness(opt,origin,probe)).qaPasswordTurnstileRequired).toBe(false);
 expect(qaWebPasswordChallengeRequired(opt,"https://velseller.pages.dev")).toBe(true);
 expect(qaWebPasswordChallengeRequired({...opt,ENVIRONMENT:"production"},origin)).toBe(true);
 expect(qaWebPasswordChallengeRequired({...opt,AUTH_QA_DB_MARKER:undefined},origin)).toBe(true);
 expect((await identityReadiness(qa,origin,probe)).verifiedSignup).toBe(false);
 expect((await identityReadiness({...qa,ENVIRONMENT:"production"},origin,probe)).passwordLogin).toBe(false);
 expect((await identityReadiness({...qa,AUTH_QA_DB_MARKER:undefined},origin,probe)).passwordLogin).toBe(false);
 expect((await identityReadiness(qa,"https://velseller.pages.dev",probe)).passwordLogin).toBe(false);
});
