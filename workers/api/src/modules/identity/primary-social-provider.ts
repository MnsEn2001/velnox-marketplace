/** Provider verification for primary marketplace accounts, distinct from legacy QA.
 * Only an authenticated issuer+subject is used for account lookup; email never grants access.
 */
export type SocialProvider = "google" | "line";
export type SocialConfig = {provider:SocialProvider;clientId:string;clientSecret:string;redirectUri:string};
const enc=new TextEncoder();
// Workers with the deployed 2024-11-01 compatibility date reject
// redirect:"error" before sending a request. Manual mode never follows a
// redirect; reject 3xx responses explicitly before parsing provider bodies.
const noRedirect="manual" as const;
export type GoogleFailureCode="G03"|"G04"|"G05"|"G06";
const safeGoogleFailures:readonly GoogleFailureCode[]=["G03","G04","G05","G06"];
const denied=(code:GoogleFailureCode="G06")=>Object.assign(new Error("Social identity verification failed."),{status:401,googleFailureCode:code});
export function safeGoogleFailureCode(error:unknown):GoogleFailureCode{
 const candidate=error instanceof Error?(error as Error&{googleFailureCode?:unknown}).googleFailureCode:null;
 return safeGoogleFailures.includes(candidate as GoogleFailureCode)?candidate as GoogleFailureCode:"G06";
}
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const noncePattern=/^[a-f0-9]{64}$/;
export const socialRandom=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
export const socialChallenge=async(v:string)=>b64(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(v))));
const decode=(value:string)=>{
 if(!/^[A-Za-z0-9_-]+$/.test(value))throw denied();
 const bytes=Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
 if(b64(bytes)!==value)throw denied();return bytes;
};
const object=(v:string)=>{const data:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(decode(v)));if(!data||typeof data!=="object"||Array.isArray(data))throw denied();return data as Record<string,unknown>};
function claimsSubject(claim:Record<string,unknown>,config:SocialConfig,nonce:string,now:number){
 const secs=Math.floor(now/1000);
 const issuer=config.provider==="google"?["https://accounts.google.com","accounts.google.com"]:["https://access.line.me"];
 if(!issuer.includes(String(claim.iss))||claim.aud!==config.clientId||
 (claim.azp!==undefined&&claim.azp!==config.clientId)||claim.nonce!==nonce||
 typeof claim.exp!=="number"||!Number.isSafeInteger(claim.exp)||claim.exp<=secs||
 typeof claim.iat!=="number"||!Number.isSafeInteger(claim.iat)||claim.iat>secs+60||claim.iat<secs-660||claim.exp<=claim.iat||
 (claim.nbf!==undefined&&(typeof claim.nbf!=="number"||!Number.isSafeInteger(claim.nbf)||claim.nbf>secs))||
 typeof claim.sub!=="string"||claim.sub.length<1||claim.sub.length>255||!/^[A-Za-z0-9_.:-]+$/.test(claim.sub))throw denied();
 return claim.sub;
}
async function googleSubject(raw:string,config:SocialConfig,nonce:string,request:typeof fetch,now:number){
 const parts=raw.split(".");if(parts.length!==3)throw denied();
 const [h,p,s]=parts as [string,string,string],head=object(h),claims=object(p);
 if(head.alg!=="RS256"||typeof head.kid!=="string"||!head.kid||head.kid.length>256||head.crit!==undefined)throw denied();
 const certs=await request("https://www.googleapis.com/oauth2/v3/certs",{redirect:noRedirect,signal:AbortSignal.timeout(8000)}).catch(()=>{throw denied("G05")});
 if(!certs.ok)throw denied("G05");
 const keys=((await certs.json()) as {keys?:Array<JsonWebKey&{kid?:string}>}).keys?.filter(k=>k.kid===head.kid&&k.kty==="RSA"&&k.alg==="RS256"&&k.use==="sig");
 if(keys?.length!==1)throw denied();
 const key=await crypto.subtle.importKey("jwk",keys[0]!,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(s),enc.encode(h+"."+p)))throw denied();
 const subject=claimsSubject(claims,config,nonce,now);
 // Google email is used only for a new registration, never for account lookup.
 // Retain Velnox's independent email-verification/payment readiness gates.
 const email=typeof claims.email==="string"?claims.email.trim().toLowerCase():"";
 const verified=claims.email_verified===true&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!/[\u0000-\u001f\u007f]/.test(email);
 const display=typeof claims.name==="string"?claims.name.replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,100):"";
 return {subject,registration:verified?{email,name:display||email.split("@")[0]!.slice(0,100)}:undefined};
}
export async function socialAuthorizationUrl(config:SocialConfig,state:string,nonce:string,verifier:string){
 if(![state,nonce,verifier].every(x=>noncePattern.test(x)))throw denied();
 const q=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:"code",scope:config.provider==="google"?"openid email profile":"openid profile",state,nonce,code_challenge:await socialChallenge(verifier),code_challenge_method:"S256"});
 if(config.provider==="google")q.set("prompt","select_account");
 return (config.provider==="google"?"https://accounts.google.com/o/oauth2/v2/auth?":"https://access.line.me/oauth2/v2.1/authorize?")+q.toString();
}
export type SocialIdentity={provider:SocialProvider;subject:string;registration?:{email:string;name:string}};
export async function exchangePrimarySocial(config:SocialConfig,code:string,proof:{nonce:string;verifier:string},request:typeof fetch=fetch,now=Date.now()):Promise<SocialIdentity>{
 try{
  if(!code||code.length>2048||!noncePattern.test(proof.nonce)||!noncePattern.test(proof.verifier))throw denied("G04");
  const url=config.provider==="google"?"https://oauth2.googleapis.com/token":"https://api.line.me/oauth2/v2.1/token";
  const res=await request(url,{method:"POST",redirect:noRedirect,signal:AbortSignal.timeout(10000),
   body:new URLSearchParams({grant_type:"authorization_code",client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,code,code_verifier:proof.verifier})}).catch(()=>{throw denied("G05")});
  if(res.status>=300&&res.status<400)throw denied("G05");
  if(!res.ok){
   // Only classify fixed documented error enums. Never return/log provider
   // descriptions, codes, tokens, client credentials or response bodies.
   const issue=await res.json().catch(()=>null) as {error?:unknown}|null;
   throw denied(issue?.error==="invalid_client"||issue?.error==="unauthorized_client"?"G03":issue?.error==="invalid_grant"?"G04":res.status>=500||res.status===429?"G05":"G06");
  }
  const raw=((await res.json()) as {id_token?:unknown}).id_token;
  if(typeof raw!=="string"||!raw||raw.length>16000)throw denied();
  if(config.provider==="google")return {provider:config.provider,...await googleSubject(raw,config,proof.nonce,request,now)};
  // LINE verifies the signature and token claims at its own endpoint. No profile
  // data from the app/browser is trusted, and no email scope is required for linking.
  const verified=await request("https://api.line.me/oauth2/v2.1/verify",{method:"POST",redirect:noRedirect,signal:AbortSignal.timeout(8000),
   body:new URLSearchParams({id_token:raw,client_id:config.clientId,nonce:proof.nonce})});
  if(!verified.ok)throw denied();
  return {provider:config.provider,subject:claimsSubject(await verified.json() as Record<string,unknown>,config,proof.nonce,now)};
 }catch(error){throw denied(safeGoogleFailureCode(error));}
}
