import { isTrustedAuthOrigin } from "./identity-policy.js";

export type AuthTurnstileAction="password_login"|"password_register"|"email_signup_start"|"email_signup_complete"|"google_start"|"mobile_password_login"|"mobile_password_register";
export async function verifyTurnstileToken(token: unknown,secretKey: string|undefined,ip: string|undefined,origin: string|undefined,action: AuthTurnstileAction,siteverify:typeof fetch=globalThis.fetch.bind(globalThis)):Promise<boolean>{
  if(typeof token!=="string"||!token||token.length>2048||!secretKey||/^[123]x0000/.test(secretKey)||!origin||!isTrustedAuthOrigin(origin))return false;
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),5000);
  try{
    const form=new URLSearchParams({secret:secretKey,response:token});
    if(ip)form.set("remoteip",ip);
    const res=await siteverify("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:form,redirect:"error",signal:controller.signal});
    if(!res.ok)return false;
    const outcome=await res.json() as {success?:boolean;hostname?:string;action?:string};
    return outcome.success===true&&outcome.hostname===new URL(origin).hostname&&outcome.action===action;
  }catch{return false;}finally{clearTimeout(timeout);}
}
