import { isTrustedAuthOrigin } from "./identity-policy.js";

export type AuthTurnstileAction="password_login"|"password_register"|"email_signup_start"|"email_signup_complete"|"google_start"|"social_start"|"mobile_password_login"|"mobile_password_register";
export type TurnstileVerdict =
  | {ok:true}
  | {ok:false; reason:"invalid_token"|"expired_or_duplicate"|"configuration"|"provider_unavailable"|"hostname_mismatch"|"action_mismatch"; diagnostic?:string};

function transportDiagnostic(error:unknown,aborted:boolean){
  if(aborted)return "timeout";
  if(error instanceof SyntaxError)return "invalid_json";
  const message=error instanceof Error?error.message.toLowerCase():"";
  if(/illegal invocation|incompatible receiver|invalid this/.test(message))return "fetch_invocation";
  if(/redirect/.test(message))return "fetch_redirect";
  if(/body|urlsearchparams|content.type|stream/.test(message))return "fetch_body";
  if(/not allowed|forbidden|blocked|denied|policy|disallow/.test(message))return "fetch_denied";
  if(/certificate|ssl|tls/.test(message))return "fetch_tls";
  if(/dns|resolve|lookup|hostname|name resolution/.test(message))return "fetch_dns";
  if(/network|connection|socket|fetch failed|fetch error/.test(message))return "fetch_network";
  return "transport";
}
type SiteverifyFetch=(input:string,init:RequestInit)=>Promise<Response>;
const directSiteverify:SiteverifyFetch=(input,init)=>fetch(input,init);
const knownErrors = new Set(["missing-input-secret","invalid-input-secret","missing-input-response","invalid-input-response","bad-request","timeout-or-duplicate","internal-error"]);
const failure = (action:AuthTurnstileAction,reason:Extract<TurnstileVerdict,{ok:false}>["reason"],diagnostic?:string):TurnstileVerdict => {
  // Deliberately bounded: never record a raw token, secret, client IP, email,
  // provider payload, or exception-dependent message.
  console.warn("turnstile_siteverify",action,reason,diagnostic??"");
  return {ok:false,reason,...(diagnostic?{diagnostic}:{})};
};

/** A single logical redemption with one bounded transport retry. Never retry a
 * rejected, expired, or already-consumed token or accept an alternate action. */
export async function verifyTurnstileDetailed(token:unknown,secretKey:string|undefined,ip:string|undefined,origin:string|undefined,action:AuthTurnstileAction,siteverify:SiteverifyFetch=directSiteverify):Promise<TurnstileVerdict>{
  if(typeof token!=="string"||!token||token.length>2048||/[\u0000-\u001f\u007f]/u.test(token))return failure(action,"invalid_token");
  if(!secretKey||/^[123]x0000/.test(secretKey)||!origin||!isTrustedAuthOrigin(origin))return failure(action,"configuration");
  // Cloudflare supports an idempotency key for retrying a timed-out validation.
  // The key is unique per logical redemption and is never derived from the token.
  const form=new URLSearchParams({secret:secretKey,response:token,idempotency_key:crypto.randomUUID()});
  if(ip)form.set("remoteip",ip);
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),6000);
    try{
      const res=await siteverify("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
        method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},
        body:form,redirect:"manual",signal:controller.signal});
      if(!res.ok){if(attempt===0&&[429,500,502,503,504].includes(res.status))continue;return failure(action,"provider_unavailable",`http_${res.status}`);}
      const outcome=await res.json() as {success?:boolean;hostname?:string;action?:string;"error-codes"?:unknown};
      if(outcome?.success!==true){
        const codes=Array.isArray(outcome?.["error-codes"])?outcome["error-codes"].filter((v):v is string=>typeof v==="string"&&knownErrors.has(v)):[];
        if(codes.includes("missing-input-secret")||codes.includes("invalid-input-secret"))return failure(action,"configuration");
        if(codes.includes("timeout-or-duplicate"))return failure(action,"expired_or_duplicate");
        if(codes.includes("internal-error")){if(attempt===0)continue;return failure(action,"provider_unavailable","provider_internal");}
        return failure(action,"invalid_token");
      }
      if(outcome.hostname!==new URL(origin).hostname)return failure(action,"hostname_mismatch");
      if(outcome.action!==action)return failure(action,"action_mismatch");
      return {ok:true};
    }catch(error){if(attempt===0)continue;const detail=transportDiagnostic(error,controller.signal.aborted);return failure(action,"provider_unavailable",detail);}
    finally{clearTimeout(timeout);}
  }
  return failure(action,"provider_unavailable");
}

export async function verifyTurnstileToken(token:unknown,secretKey:string|undefined,ip:string|undefined,origin:string|undefined,action:AuthTurnstileAction,siteverify:SiteverifyFetch=directSiteverify):Promise<boolean>{
  return (await verifyTurnstileDetailed(token,secretKey,ip,origin,action,siteverify)).ok;
}
