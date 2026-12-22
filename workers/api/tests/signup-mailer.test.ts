import {describe,it,expect} from "bun:test";
import {configuredSignupMailer} from "../src/modules/identity/signup-mailer.js";
const qa={ENVIRONMENT:"qa",AUTH_EMAIL_SIGNUP_ENABLED:"1",AUTH_EMAIL_MODE:"resend-test",AUTH_QA_EMAIL:"qa@example.invalid",AUTH_QA_DB_MARKER:"b".repeat(64),RESEND_TEST_API_KEY:"re_fixture_local_only_never_real"};
const code="a".repeat(64);
describe("domainless QA sending (mock HTTP only)",()=>{
 it("cannot turn on Resend test sender in production or without explicit flag and recipient",()=>{
  for(const env of [{...qa,ENVIRONMENT:"production"},{...qa,AUTH_EMAIL_SIGNUP_ENABLED:"0"},{...qa,AUTH_QA_EMAIL:undefined},{...qa,RESEND_TEST_API_KEY:undefined},{...qa,AUTH_QA_DB_MARKER:undefined}])
   expect(configuredSignupMailer(env)).toBeNull();
 });
 it("sends only to exact account address and official endpoint, no retries or fallback",async()=>{
  let calls=0;
  const f=async(url:any,init:any)=>{calls++;expect(url).toBe("https://api.resend.com/emails");expect(init.redirect).toBe("error");
   const body=JSON.parse(init.body);expect(body.to).toEqual(["qa@example.invalid"]);expect(body.from).toContain("onboarding@resend.dev");expect(body.text).toContain(code);
   return Response.json({id:"fixture-123"});};
  const m=configuredSignupMailer(qa,f as typeof fetch)!;
  expect(m.accepts("QA@example.invalid")).toBe(true);expect(m.accepts("outsider@example.invalid")).toBe(false);
  await expect(m.sendCode("outsider@example.invalid",code)).rejects.toThrow();expect(calls).toBe(0);
  await m.sendCode("QA@example.invalid",code);expect(calls).toBe(1);
 });
 it("fails closed when provider refuses or returns no receipt",async()=>{
  for(const r of [new Response("error",{status:429}),Response.json({})]){
   const m=configuredSignupMailer(qa,(async()=>r) as unknown as typeof fetch)!;
   await expect(m.sendCode("qa@example.invalid",code)).rejects.toThrow();
  }
 });
 it("preserves production Cloudflare mail binding, no Resend fallback",async()=>{
  let calls=0;
  const m=configuredSignupMailer({ENVIRONMENT:"production",AUTH_EMAIL_SIGNUP_ENABLED:"1",AUTH_EMAIL_FROM:"verify@example.invalid",AUTH_EMAIL:{async send(){calls++;}}})!;
  await m.sendCode("user@example.invalid",code);expect(calls).toBe(1);
 });
});
