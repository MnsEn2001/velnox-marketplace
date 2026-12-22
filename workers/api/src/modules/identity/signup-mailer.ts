import type {Bindings} from "../../types.js";
import {emailSchema} from "@velnox/validation";
import type {VerificationMailer} from "./email-verification.js";
export type ConfiguredMailer = VerificationMailer & {accepts(email:string):boolean};

const textFor=(code:string)=>"รหัสสำหรับสมัครสมาชิก Velnox (ใช้ได้ครั้งเดียวใน 15 นาที): "+code+
 "\nหากคุณไม่ได้ขอสมัครบัญชี ไม่ต้องดำเนินการใด ๆ ห้ามแชร์รหัสนี้กับผู้อื่น";
const subject="Velnox: ยืนยันการสมัครสมาชิก";

/** Only the QA Worker may use Resend's shared sender, and only its explicitly
 * configured account recipient. It never falls back from production delivery. */
export function configuredSignupMailer(env:Bindings|undefined,deliver:typeof fetch=fetch):ConfiguredMailer|null{
 if(!env||env.AUTH_EMAIL_SIGNUP_ENABLED!=="1")return null;
 if(env.AUTH_EMAIL_MODE==="resend-test"){
  if(env.ENVIRONMENT!=="qa"||!env.AUTH_QA_DB_MARKER||!/^[a-f0-9]{64}$/.test(env.AUTH_QA_DB_MARKER))return null;
  const recipient=env.AUTH_QA_EMAIL?.trim().toLowerCase();
  const key=env.RESEND_TEST_API_KEY;
  if(!recipient||!emailSchema.safeParse(recipient).success||!key||!/^re_[A-Za-z0-9_-]{12,}$/.test(key))return null;
  const accepts=(email:string)=>email.trim().toLowerCase()===recipient;
  return {accepts,async sendCode(email,code){
   if(!accepts(email))throw Error("QA recipient not allowed.");
   if(!/^[a-f0-9]{64}$/.test(code))throw Error("Invalid verification code.");
   const response=await deliver("https://api.resend.com/emails",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({from:"Velnox Test <onboarding@resend.dev>",to:[recipient],subject:"[ทดสอบ] "+subject,text:textFor(code)}),
   });
   if(!response.ok)throw Error("QA email delivery failed.");
   const result=await response.json() as {id?:unknown};
   if(typeof result.id!=="string"||!result.id)throw Error("QA email delivery not accepted.");
  }};
 }
 if(env.AUTH_EMAIL_MODE&&env.AUTH_EMAIL_MODE!=="cloudflare")return null;
 const email=env.AUTH_EMAIL,from=env.AUTH_EMAIL_FROM;
 if(typeof email?.send!=="function"||typeof from!=="string"||!emailSchema.safeParse(from).success)return null;
 return {accepts:()=>true,async sendCode(to,code){await email.send({to,from,subject,text:textFor(code)});}};
}
