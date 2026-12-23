import { isTrustedAuthOrigin } from "./identity-policy.js";

export type AuthTurnstileAction="password_login"|"password_register"|"email_signup_start"|"email_signup_complete"|"google_start"|"mobile_password_login"|"mobile_password_register";
export async function verifyTurnstileToken(token: unknown,secretKey: string|undefined,ip: string|undefined,origin: string|undefined,action: AuthTurnstileAction,siteverify:typeof fetch=globalThis.fetch.bind(globalThis)):Promise<boolean>{
  if(typeof token!=="string"||!token||token.length>2048||!secretKey||/^[123]x0000/.test(secretKey)||!origin||!isTrustedAuthOrigin(origin))return false;
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),10000);
  try{
    const form=new URLSearchParams({secret:secretKey,response:token});
    if(ip)form.set("remoteip",ip);
    const res=await siteverify("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:form,redirect:"error",signal:controller.signal});
    if(!res.ok){console.warn("turnstile_siteverify",action,"provider_http");return false;}
    const outcome=await res.json() as {success?:boolean;hostname?:string;action?:string};
    if(outcome.success!==true){console.warn("turnstile_siteverify",action,"provider_rejected");return false;}
    if(outcome.hostname!==new URL(origin).hostname){console.warn("turnstile_siteverify",action,"hostname_mismatch");return false;}
    if(outcome.action!==action){console.warn("turnstile_siteverify",action,"action_mismatch");return false;}
    return true;
  }catch{console.warn("turnstile_siteverify",action,controller.signal.aborted?"timeout":"transport_failure");return false;}finally{clearTimeout(timeout);}
}
